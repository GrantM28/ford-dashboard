import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import {request as httpRequest} from 'node:http';
import { createDashboardServer, validateEnvironment } from './selfhost-server.mjs';
import { randomBytes, scryptSync } from 'node:crypto';
const env = { APP_ORIGIN:'https://ford.gmadi.me', DASHBOARD_USER:'admin', DASHBOARD_PASSWORD:'test-password-only-12345', SESSION_KEY:'test'.repeat(16), FORD_CLIENT_ID:'test-client', FORD_CLIENT_SECRET:'test-secret', FORD_AUTH_URL:'https://ford.test/authorize', FORD_TOKEN_URL:'https://ford.test/token', FORD_API_BASE_URL:'https://ford.test', FORD_SCOPES:'test-scope' };
let server, base, loginCookie, csrf, garageRateLimited=false;
const networkFetch=globalThis.fetch;
const jar = response => response.headers.getSetCookie().filter(c=>!c.includes('Max-Age=0')).map(c=>c.split(';')[0]).join('; ');
async function form(url=base){const r=await fetch(url+'/login',{redirect:'manual'});const html=await r.text();return {cookie:jar(r),token:html.match(/name="csrf" value="([^"]+)"/)[1],html,response:r};}
async function login(url=base,password=env.DASHBOARD_PASSWORD,username='admin') { const f=await form(url);return fetch(url+'/login',{method:'POST',redirect:'manual',headers:{Origin:env.APP_ORIGIN,Cookie:f.cookie,'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({username,password,csrf:f.token})}); }
async function start(config=env,options={}) {const s=createDashboardServer(config,options);s.listen(0,'127.0.0.1');await once(s,'listening');return {server:s,url:`http://127.0.0.1:${s.address().port}`};}
async function stop(s){s.closeAllConnections();await new Promise(resolve=>s.close(resolve));}
before(async()=>{
  ({server,url:base}=await start());
  globalThis.fetch=async(input,options)=>{
    if(String(input)===env.FORD_TOKEN_URL){assert.equal(options.body.get('client_secret'),env.FORD_CLIENT_SECRET);assert.equal(options.body.get('scope'),env.FORD_SCOPES);return Response.json({access_token:'mock-access-token',refresh_token:'mock-refresh-token',expires_in:1800});}
    if(String(input)==='https://ford.test/v1/garage'){assert.equal(options.headers.Authorization,'Bearer mock-access-token');if(garageRateLimited)return Response.json({error:'Too many requests'},{status:429,headers:{'Retry-After':'90'}});return Response.json({vehicles:[{model:'Test Ford'}]});}
    return networkFetch(input,options);
  };
  const response=await login();assert.equal(response.status,303);loginCookie=jar(response);
  const r=await fetch(base+'/api/auth/session',{headers:{Cookie:loginCookie}});csrf=(await r.json()).csrf;
});
after(async()=>{globalThis.fetch=networkFetch;if(server)await stop(server)});
test('startup requires valid credentials, a session key, and HTTPS public origin',()=>{
  assert.throws(()=>validateEnvironment({}),/DASHBOARD_PASSWORD/);
  assert.throws(()=>validateEnvironment({...env,SESSION_KEY:''}),/SESSION_KEY/);
  assert.throws(()=>validateEnvironment({...env,APP_ORIGIN:'http://ford.gmadi.me'}),/HTTPS/);
  assert.throws(()=>validateEnvironment({...env,FORD_REDIRECT_URI:'https://old.test/callback'}),/FORD_REDIRECT_URI/);
  assert.throws(()=>validateEnvironment({...env,DASHBOARD_PASSWORD_HASH:'bad'}),/scrypt/);
});
test('healthcheck is public, but APIs and dashboard require a valid session',async()=>{
  let r=await fetch(base+'/healthz');assert.deepEqual(await r.json(),{status:'ok'});
  r=await fetch(base+'/',{redirect:'manual'});assert.equal(r.status,303);assert.equal(r.headers.get('location'),'/login');
  for(const path of ['/api/ford/status','/api/ford/connect','/api/ford/callback','/api/ford/data/garage','/api/auth/session']){r=await fetch(base+path);assert.equal(r.status,401);}
  r=await fetch(base+'/',{redirect:'manual',headers:{Cookie:'__Host-fm_session=forged'}});assert.equal(r.status,303);
});
test('login form uses CSRF, password autocomplete, and security headers',async()=>{
  const {response:r,html}=await form();assert.ok(html.includes('autocomplete="current-password"'));assert.ok(!html.includes(env.DASHBOARD_PASSWORD));
  assert.ok(r.headers.get('set-cookie').includes('Secure'));assert.ok(r.headers.get('set-cookie').includes('HttpOnly'));
  assert.ok(r.headers.get('content-security-policy').includes("frame-ancestors 'none'"));assert.ok(r.headers.get('content-security-policy').includes('frame-src https://www.openstreetmap.org;'));assert.equal(r.headers.get('x-frame-options'),'DENY');assert.equal(r.headers.get('referrer-policy'),'same-origin');assert.ok(r.headers.get('strict-transport-security'));
});
test('login rejects cross-origin submissions, invalid CSRF, and oversized input',async()=>{
  let r=await fetch(base+'/login',{method:'POST',headers:{Origin:'https://evil.test'},body:'x'});assert.equal(r.status,403);
  r=await fetch(base+'/login',{method:'POST',headers:{Origin:env.APP_ORIGIN,'Content-Type':'application/x-www-form-urlencoded'},body:'username=admin&password=bad&csrf=forged'});assert.equal(r.status,403);
  r=await fetch(base+'/login',{method:'POST',headers:{Origin:env.APP_ORIGIN,'Content-Type':'application/x-www-form-urlencoded'},body:'a'.repeat(9000)});assert.equal(r.status,413);
});
test('incorrect login gives a generic failure and no dashboard session',async()=>{
  for(const [password,username] of [['wrong','admin'],['wrong','unknown']]){const r=await login(base,password,username);assert.equal(r.status,401);assert.ok((await r.text()).includes('Username or password is incorrect.'));assert.ok(!r.headers.get('set-cookie').includes('__Host-fm_session='));}
});
test('authenticated dashboard uses an external script, strict CSP, and no inline JS handlers or external fonts',async()=>{
  let r=await fetch(base,{headers:{Cookie:loginCookie}});assert.equal(r.status,200);let html=await r.text();assert.ok(html.includes('FordMetrics — Vehicle dashboard'));assert.ok(html.includes('Sign out'));assert.ok(!/\son(?:click|input)=/.test(html));assert.ok(!html.includes('fonts.googleapis'));
  let csp=r.headers.get('content-security-policy');assert.ok(csp.includes("script-src 'self'"));assert.ok(html.includes('data-cfasync="false" src="/assets/dashboard.js"'));assert.ok(!html.includes('<script>'));assert.ok(csp.includes("script-src-attr 'none'"));assert.ok(!csp.includes("script-src 'unsafe-inline'"));
  r=await fetch(base,{method:'HEAD',headers:{Cookie:loginCookie}});assert.equal(await r.text(),'');
});
test('mutations require both correct Origin and the session-specific CSRF token',async()=>{
  for(const headers of [{Cookie:loginCookie,Origin:'https://evil.test','X-CSRF-Token':csrf},{Cookie:loginCookie,Origin:env.APP_ORIGIN},{Cookie:loginCookie,Origin:env.APP_ORIGIN,'X-CSRF-Token':'wrong'}]){let r=await fetch(base+'/api/ford/disconnect',{method:'POST',headers});assert.equal(r.status,403)}
  const r=await fetch(base+'/api/ford/disconnect',{method:'POST',headers:{Cookie:loginCookie,Origin:env.APP_ORIGIN,'X-CSRF-Token':csrf,'X-Forwarded-Proto':'http'}});assert.equal(r.status,200);assert.ok(r.headers.get('set-cookie').includes('Secure'));
});
test('Ford OAuth roundtrip preserves cookies and uses authorized allowlisted requests',async()=>{
  let r=await fetch(base+'/api/ford/connect',{headers:{Cookie:loginCookie},redirect:'manual'});assert.equal(r.status,302);const location=new URL(r.headers.get('location'));let oauth=jar(r);assert.equal(location.searchParams.get('redirect_uri'),env.APP_ORIGIN+'/api/ford/callback');
  r=await fetch(base+'/api/ford/callback?state='+location.searchParams.get('state')+'&code=mock-code',{headers:{Cookie:loginCookie+'; '+oauth,'Sec-Fetch-Site':'cross-site'},redirect:'manual'});assert.equal(r.status,302);assert.equal(r.headers.get('location'),'/#overview');assert.equal(r.headers.getSetCookie().length,2);const ford=jar(r);
  assert.ok(!ford.includes('mock-access-token'));r=await fetch(base+'/api/ford/data/garage',{headers:{Cookie:loginCookie+'; '+ford}});assert.equal((await r.json()).vehicles[0].model,'Test Ford');
});
test('logout clears vehicle cookies and revokes replay of the previous session',async()=>{
  let r=await login();const cookie=jar(r);r=await fetch(base+'/api/auth/session',{headers:{Cookie:cookie}});const s=await r.json();
  r=await fetch(base+'/api/auth/logout',{method:'POST',headers:{Cookie:cookie,Origin:env.APP_ORIGIN,'X-CSRF-Token':s.csrf}});assert.equal(r.status,200);assert.equal(r.headers.getSetCookie().length,4);assert.ok(r.headers.getSetCookie().every(c=>c.includes('Max-Age=0')));
  r=await fetch(base+'/api/auth/session',{headers:{Cookie:cookie}});assert.equal(r.status,401);
});
test('idle and absolute expiry are enforced by the server',async()=>{
  let now=Date.now();const other=await start(env,{now:()=>now});
  try{let r=await login(other.url);let cookie=jar(r);now+=31*60*1000;r=await fetch(other.url+'/api/auth/session',{headers:{Cookie:cookie}});assert.equal(r.status,401);
    r=await login(other.url);cookie=jar(r);for(let i=0;i<16;i++){now+=29*60*1000;r=await fetch(other.url+'/api/auth/session',{headers:{Cookie:cookie}});assert.equal(r.status,200)}now+=20*60*1000;r=await fetch(other.url+'/api/auth/session',{headers:{Cookie:cookie}});assert.equal(r.status,401);
  }finally{await stop(other.server)}
});
test('password hash configuration works without a plaintext password',async()=>{
  const salt=randomBytes(16);const hash='scrypt$'+salt.toString('hex')+'$'+scryptSync(env.DASHBOARD_PASSWORD,salt,64).toString('hex');const other=await start({...env,DASHBOARD_PASSWORD:undefined,DASHBOARD_PASSWORD_HASH:hash});try{let r=await login(other.url);assert.equal(r.status,303)}finally{await stop(other.server)}
});
test('repeated failed logins are throttled without trusting forged IP headers',async()=>{
  const other=await start();try{for(let i=0;i<10;i++){const r=await login(other.url,'wrong');assert.equal(r.status,401)}let r=await login(other.url,'wrong');assert.equal(r.status,429);assert.ok(Number(r.headers.get('retry-after'))>0)}finally{await stop(other.server)}
});

test('favicon and a second login tab do not invalidate an open sign-in form',async()=>{
  const f=await form();let r=await fetch(base+'/favicon.ico');assert.equal(r.status,204);assert.equal(r.headers.get('set-cookie'),null);
  r=await fetch(base+'/login',{headers:{Cookie:f.cookie},redirect:'manual'});assert.equal(jar(r),f.cookie);
  r=await fetch(base+'/login',{method:'POST',redirect:'manual',headers:{Origin:env.APP_ORIGIN,Cookie:f.cookie,'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({username:'admin',password:env.DASHBOARD_PASSWORD,csrf:f.token})});assert.equal(r.status,303);
});

test('dashboard JavaScript is authenticated and served independently of HTML rewriting',async()=>{
 let r=await fetch(base+'/assets/dashboard.js',{redirect:'manual'});assert.equal(r.status,303);
 r=await fetch(base+'/assets/dashboard.js',{headers:{Cookie:loginCookie}});assert.equal(r.status,200);assert.ok(r.headers.get('content-type').includes('javascript'));assert.equal(r.headers.get('cache-control'),'no-store');const script=await r.text();new Function(script);assert.ok(script.includes('showFordFailure'));assert.ok(!script.includes(env.FORD_CLIENT_SECRET));
});
test('Ford provider errors keep safe identifiers and never echo raw descriptions or secrets',async()=>{
 let r=await fetch(base+'/api/ford/connect',{headers:{Cookie:loginCookie},redirect:'manual'});const start=new URL(r.headers.get('location'));const oauth=jar(r);
 const params=new URLSearchParams({state:start.searchParams.get('state'),error:'server_error',error_description:'AADB2C90075: RESTApiCallForUserInfo failed. private-sentinel-secret access_token=raw-token-secret Correlation ID: 508c9f05-df20-43ed-931f-a279e0029049'});
 const warnings=[];const original=console.warn;console.warn=(...a)=>warnings.push(a.join(' '));
 try{r=await fetch(base+'/api/ford/callback?'+params,{headers:{Cookie:loginCookie+'; '+oauth},redirect:'manual'});}finally{console.warn=original}
 const location=r.headers.get('location');const error=new URL(location,env.APP_ORIGIN);assert.equal(error.searchParams.get('ford_error'),'provider_error');assert.equal(error.searchParams.get('ford_provider'),'server_error');assert.equal(error.searchParams.get('ford_code'),'AADB2C90075');assert.equal(error.searchParams.get('ford_correlation'),'508c9f05-df20-43ed-931f-a279e0029049');assert.ok(!location.includes('private-sentinel'));assert.ok(!warnings.join(' ').includes('raw-token-secret'));assert.ok(!warnings.join(' ').includes('private-sentinel'));
});
test('invalid callback state remains rejected even when a provider error is supplied',async()=>{
 let r=await fetch(base+'/api/ford/connect',{headers:{Cookie:loginCookie},redirect:'manual'});const oauth=jar(r);
 r=await fetch(base+'/api/ford/callback?state=wrong&error=server_error&error_description=AADB2C90075',{headers:{Cookie:loginCookie+'; '+oauth},redirect:'manual'});const location=new URL(r.headers.get('location'),env.APP_ORIGIN);assert.equal(location.searchParams.get('ford_error'),'state_mismatch');assert.equal(location.searchParams.get('ford_code'),null);
});

test('Ford throttling preserves HTTP 429 and retry timing for the dashboard',async()=>{let r=await fetch(base+'/api/ford/connect',{headers:{Cookie:loginCookie},redirect:'manual'});const authUrl=new URL(r.headers.get('location'));const oauth=jar(r);r=await fetch(base+'/api/ford/callback?state='+authUrl.searchParams.get('state')+'&code=fixture-code',{headers:{Cookie:loginCookie+'; '+oauth},redirect:'manual'});const ford=jar(r);garageRateLimited=true;try{r=await fetch(base+'/api/ford/data/garage',{headers:{Cookie:loginCookie+'; '+ford}});assert.equal(r.status,429);assert.equal(r.headers.get('retry-after'),'90');assert.ok((await r.json()).error.includes('rate limit'));}finally{garageRateLimited=false}});

test('Ford authorization survives dashboard logout and a fresh browser login without Ford cookies',async()=>{const other=await start();try{let r=await login(other.url);const cookie=jar(r);r=await fetch(other.url+'/api/auth/session',{headers:{Cookie:cookie}});const token=(await r.json()).csrf;r=await fetch(other.url+'/api/ford/connect',{headers:{Cookie:cookie},redirect:'manual'});const auth=new URL(r.headers.get('location'));const oauth=jar(r);r=await fetch(other.url+'/api/ford/callback?state='+auth.searchParams.get('state')+'&code=fixture-code',{headers:{Cookie:cookie+'; '+oauth},redirect:'manual'});assert.equal(r.status,302);r=await fetch(other.url+'/api/auth/logout',{method:'POST',headers:{Cookie:cookie,Origin:env.APP_ORIGIN,'X-CSRF-Token':token}});assert.equal(r.status,200);r=await login(other.url);const fresh=jar(r);r=await fetch(other.url+'/api/ford/status',{headers:{Cookie:fresh}});const status=await r.json();assert.equal(status.connected,true);assert.equal(status.connection.canRefresh,true);assert.ok(!JSON.stringify(status).includes('mock-refresh-token'));r=await fetch(other.url+'/api/ford/data/garage',{headers:{Cookie:fresh}});assert.equal(r.status,200);}finally{await stop(other.server)}});

test('Ford redirect chains can return to the dashboard document while cross-site API requests stay blocked',async()=>{const headers={Cookie:loginCookie,'Sec-Fetch-Site':'cross-site','Sec-Fetch-Mode':'navigate','Sec-Fetch-Dest':'document'};const navigation=await new Promise((resolve,reject)=>{httpRequest(base+'/?ford_error=storage_unavailable',{headers},response=>{let body='';response.on('data',chunk=>body+=chunk);response.on('end',()=>resolve({status:response.statusCode,body}))}).on('error',reject).end()});assert.equal(navigation.status,200);assert.ok(navigation.body.includes('FordMetrics'));let r;r=await fetch(base+'/api/ford/status',{headers});assert.equal(r.status,403);r=await fetch(base+'/',{headers:{...headers,'Sec-Fetch-Mode':'cors','Sec-Fetch-Dest':'empty'}});assert.equal(r.status,403);r=await fetch(base+'/api/ford/disconnect',{method:'POST',headers:{...headers,Origin:env.APP_ORIGIN,'X-CSRF-Token':csrf}});assert.equal(r.status,403)});
