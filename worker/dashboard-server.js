const REQUIRED=['FORD_CLIENT_ID','FORD_CLIENT_SECRET','FORD_AUTH_URL','FORD_TOKEN_URL','FORD_API_BASE_URL','FORD_SCOPES','FORD_REDIRECT_URI','SESSION_KEY'];
const ROUTES={'garage':'/v1/garage','telemetry':'/v1/telemetry','alerts':'/v1/vehicle-health/alerts','charge-schedules':'/v1/electric/charge-schedules','departure-times':'/v1/electric/departure-times','fccs':'/v1/fccs','wallbox':'/v1/wallbox','vehicle-image':'/v1/vehicle-image'};
const enc=new TextEncoder(),dec=new TextDecoder();
function b64(bytes){return btoa(String.fromCharCode(...bytes)).replaceAll('+','-').replaceAll('/','_').replaceAll('=','')}
function unb64(value){return Uint8Array.from(atob(value.replaceAll('-','+').replaceAll('_','/')),c=>c.charCodeAt(0))}
async function key(env){return crypto.subtle.importKey('raw',await crypto.subtle.digest('SHA-256',enc.encode(env.SESSION_KEY)),{name:'AES-GCM'},false,['encrypt','decrypt'])}
async function seal(data,env,purpose){const iv=crypto.getRandomValues(new Uint8Array(12));const encrypted=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:enc.encode(purpose)},await key(env),enc.encode(JSON.stringify(data)));return b64(iv)+'.'+b64(new Uint8Array(encrypted))}
async function open(value,env,purpose){try{if(!value||!env.SESSION_KEY)return null;const [iv,bytes]=value.split('.');const data=JSON.parse(dec.decode(await crypto.subtle.decrypt({name:'AES-GCM',iv:unb64(iv),additionalData:enc.encode(purpose)},await key(env),unb64(bytes))));return data.expires>Date.now()?data:null}catch{return null}}
function cookieValue(req,name){return req.headers.get('Cookie')?.split(';').map(x=>x.trim()).find(x=>x.startsWith(name+'='))?.slice(name.length+1)}
function cookie(name,value,age,req){return `${name}=${value}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${age}${new URL(req.url).protocol==='https:'?'; Secure':''}`}
function json(data,status=200,extra={}){return new Response(JSON.stringify(data),{status,headers:{'content-type':'application/json','cache-control':'no-store',...extra}})}
function redirect(path,cookies=[]){const h=new Headers({'location':path,'cache-control':'no-store'});for(const c of cookies)h.append('set-cookie',c);return new Response(null,{status:302,headers:h})}
function configured(env){return REQUIRED.filter(x=>!env[x])}
const FORD_AUTH_INIT='https://api.vehicle.ford.com/fcon-public/v1/auth/init';
function authorizationEndpoint(env){
 const endpoint=new URL(env.FORD_AUTH_URL);
 const legacyHosts=['dah2vb2cprod.b2clogin.com','api.vehicle.ford.com'];
 const isLegacy=legacyHosts.includes(endpoint.hostname)&&endpoint.pathname.endsWith('/oauth2/v2.0/authorize')&&endpoint.searchParams.get('p')?.toLowerCase()==='b2c_1a_fcon_authorize';
 return isLegacy?new URL(FORD_AUTH_INIT):endpoint;
}
function publicEndpoint(value){try{const url=new URL(value);if(url.username||url.password)return null;for(const name of [...url.searchParams.keys()])if(!['p','country_code','language_code','locale','ui_locales'].includes(name))url.searchParams.delete(name);url.hash='';return url.href}catch{return null}}
function requestAudit(request,env){
 let endpoint=null,legacyEndpointCorrected=false;try{const candidate=authorizationEndpoint(env);legacyEndpointCorrected=candidate.href!==new URL(env.FORD_AUTH_URL).href;if(candidate.protocol==='https:'&&!candidate.username&&!candidate.password)endpoint=publicEndpoint(candidate.href)}catch{}
 return {authorizationEndpoint:endpoint,configuredAuthorizationEndpoint:publicEndpoint(env.FORD_AUTH_URL),legacyEndpointCorrected,clientId:env.FORD_CLIENT_ID||null,redirectUri:env.FORD_REDIRECT_URI||null,responseType:'code',scopes:env.FORD_SCOPES||null,pkce:'S256',stateValidation:true,tokenEndpoint:publicEndpoint(env.FORD_TOKEN_URL),apiBaseUrl:publicEndpoint(env.FORD_API_BASE_URL),clientSecretConfigured:!!env.FORD_CLIENT_SECRET,browserLanguage:request.headers.get('accept-language')||null};
}
function validConfig(env){for(const name of ['FORD_AUTH_URL','FORD_TOKEN_URL','FORD_API_BASE_URL','FORD_REDIRECT_URI']){let u=new URL(env[name]);if(u.protocol!=='https:'||u.username||u.password||[...u.searchParams.keys()].some(key=>['client_secret','access_token','refresh_token','code'].includes(key)))throw Error('A credential-free HTTPS URL is required')}if(env.SESSION_KEY.length<32)throw Error('Session key too short')}
function oauthFailure(request,reason,details={},cookies=[]){
 const parameters=new URLSearchParams({ford_error:reason});
 const allowed=['invalid_request','invalid_client','invalid_grant','invalid_scope','access_denied','unauthorized_client','server_error','temporarily_unavailable'];
 const provider=allowed.includes(details.error)?details.error:null;
 const description=typeof details.error_description==='string'?details.error_description.slice(0,4000):'';
 const code=description.match(/\bAADB2C[0-9]{5,8}\b/)?.[0];
 const correlation=description.match(/Correlation ID:\s*([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})/i)?.[1];
 if(provider)parameters.set('ford_provider',provider);if(code)parameters.set('ford_code',code);if(correlation)parameters.set('ford_correlation',correlation);
 if(Number.isInteger(details.http)&&details.http>=100&&details.http<600)parameters.set('ford_http',String(details.http));
 console.warn('[Ford OAuth]',JSON.stringify(Object.fromEntries(parameters)));
 return redirect('/?'+parameters.toString()+'#connection',cookies);
}
async function handler(request,env){const url=new URL(request.url),path=url.pathname;
<<<<<<< HEAD
if(path==='/api/ford/status'){const session=await open(cookieValue(request,'ford_session'),env,'session');return json({ready:configured(env).length===0,connected:!!session,missingKeys:configured(env),requestAudit:requestAudit(request,env),missing:configured(env).map(x=>({'FORD_AUTH_URL':'authorization URL','FORD_TOKEN_URL':'token URL','FORD_API_BASE_URL':'API base URL','FORD_SCOPES':'OAuth scopes','SESSION_KEY':'session encryption key','FORD_CLIENT_ID':'client ID','FORD_CLIENT_SECRET':'client secret','FORD_REDIRECT_URI':'redirect URI'}[x]))})}
if(path==='/api/ford/disconnect'){if(request.method!=='POST')return json({error:'Method not allowed'},405);if(request.headers.get('Origin')!==url.origin)return json({error:'Origin mismatch'},403);return json({disconnected:true},200,{'set-cookie':cookie('ford_session','',0,request)})}
=======
if(path==='/api/ford/status'){
 const legacy=await open(cookieValue(request,'ford_session'),env,'session');let connection=null;
 if(env.FORD_TOKEN_STORE){connection=await env.FORD_TOKEN_STORE.status();if(!connection.connected&&legacy?.access_token)connection={...connection,needsReconnect:true,legacySession:true};}
 const baseline=Number(env.FORD_NEW_BATTERY_CAPACITY_KWH)||91;
 return json({ready:configured(env).length===0,connected:connection?connection.connected:!!legacy,connection,newBatteryCapacityKwh:baseline>0?baseline:91,missingKeys:configured(env),requestAudit:requestAudit(request,env),missing:configured(env).map(x=>({'FORD_AUTH_URL':'authorization URL','FORD_TOKEN_URL':'token URL','FORD_API_BASE_URL':'API base URL','FORD_SCOPES':'OAuth scopes','SESSION_KEY':'session encryption key','FORD_CLIENT_ID':'client ID','FORD_CLIENT_SECRET':'client secret','FORD_REDIRECT_URI':'redirect URI'}[x]))});
}
if(path==='/api/ford/disconnect'){if(request.method!=='POST')return json({error:'Method not allowed'},405);if(request.headers.get('Origin')!==url.origin)return json({error:'Origin mismatch'},403);if(env.FORD_TOKEN_STORE)await env.FORD_TOKEN_STORE.clear();return json({disconnected:true},200,{'set-cookie':cookie('ford_session','',0,request)})}
>>>>>>> 672bd30 (ui changes)
if(path==='/api/ford/connect'){
 if(configured(env).length)return oauthFailure(request,'configuration');try{validConfig(env)}catch{return oauthFailure(request,'invalid_configuration')}
 const state=b64(crypto.getRandomValues(new Uint8Array(32))),verifier=b64(crypto.getRandomValues(new Uint8Array(32)));
 const challenge=b64(new Uint8Array(await crypto.subtle.digest('SHA-256',enc.encode(verifier))));
 const auth=authorizationEndpoint(env);auth.searchParams.set('client_id',env.FORD_CLIENT_ID);auth.searchParams.set('response_type','code');auth.searchParams.set('redirect_uri',env.FORD_REDIRECT_URI);auth.searchParams.set('scope',env.FORD_SCOPES);auth.searchParams.set('state',state);auth.searchParams.set('code_challenge',challenge);auth.searchParams.set('code_challenge_method','S256');
 return redirect(auth.href,[cookie('ford_oauth',await seal({state,verifier,expires:Date.now()+600000},env,'oauth'),600,request)]);
}
if(path==='/api/ford/callback'){
 const pending=await open(cookieValue(request,'ford_oauth'),env,'oauth');
 const clear=cookie('ford_oauth','',0,request);
 const details={error:url.searchParams.get('error'),error_description:url.searchParams.get('error_description')};
 if(!pending)return oauthFailure(request,'state_missing',details,[clear]);
 if(pending.state!==url.searchParams.get('state'))return oauthFailure(request,'state_mismatch',{},[clear]);
 if(url.searchParams.has('error'))return oauthFailure(request,'provider_error',details,[clear]);
 if(!url.searchParams.get('code'))return oauthFailure(request,'code_missing',{},[clear]);
 if(configured(env).length)return oauthFailure(request,'configuration',{},[clear]);try{validConfig(env)}catch{return oauthFailure(request,'invalid_configuration',{},[clear])}
 try{
 const r=await fetch(env.FORD_TOKEN_URL,{method:'POST',headers:{'content-type':'application/x-www-form-urlencoded'},body:new URLSearchParams({grant_type:'authorization_code',code:url.searchParams.get('code'),redirect_uri:env.FORD_REDIRECT_URI,client_id:env.FORD_CLIENT_ID,client_secret:env.FORD_CLIENT_SECRET,scope:env.FORD_SCOPES,code_verifier:pending.verifier}),signal:AbortSignal.timeout(20000),redirect:'error'});
 if(!r.ok){let failure={};try{failure=await r.json()}catch{}return oauthFailure(request,'token_exchange',{error:failure.error,error_description:failure.error_description,http:r.status},[clear])}let data;try{data=await r.json()}catch{return oauthFailure(request,'token_payload',{},[clear])}if(typeof data.access_token!=='string'||!data.access_token)return oauthFailure(request,'token_payload',{},[clear]);
 const seconds=Math.min(Number(data.expires_in)||3600,3600);if(!Number.isFinite(seconds)||seconds<=0)return oauthFailure(request,'token_expired',{},[clear]);
<<<<<<< HEAD
=======
 if(env.FORD_TOKEN_STORE){try{await env.FORD_TOKEN_STORE.save({...data,expires:Date.now()+seconds*1000});}catch{return oauthFailure(request,'storage_unavailable',{},[clear])}return redirect('/#overview',[clear,cookie('ford_session','linked',30*86400,request)]);}
>>>>>>> 672bd30 (ui changes)
 const encrypted=await seal({access_token:data.access_token,expires:Date.now()+seconds*1000},env,'session');
 if(encrypted.length>3600)return oauthFailure(request,'token_storage_limit',{},[clear]);
 return redirect('/#metrics',[clear,cookie('ford_session',encrypted,seconds,request)]);
 }catch{return oauthFailure(request,'token_network',{},[clear])}
}
if(path.startsWith('/api/ford/data/')){
 if(request.method!=='GET')return json({error:'Method not allowed'},405);
 const route=ROUTES[path.slice('/api/ford/data/'.length)];if(!route)return json({error:'Unknown data endpoint'},404);
 let accessToken;
 if(env.FORD_TOKEN_STORE){try{accessToken=await env.FORD_TOKEN_STORE.access()}catch(error){return json({error:error.message,reconnectRequired:error.code==='reconnect_required'},error.code==='reconnect_required'?401:503)}}
 else {const session=await open(cookieValue(request,'ford_session'),env,'session');if(!session)return json({error:'Authorize Ford first, or reconnect if your session expired.',reconnectRequired:true},401);accessToken=session.access_token;}
 validConfig(env);const target=new URL(env.FORD_API_BASE_URL.replace(/\/$/,'')+route);
<<<<<<< HEAD
 const r=await fetch(target,{headers:{Authorization:'Bearer '+session.access_token,Accept:'application/json'},signal:AbortSignal.timeout(20000),redirect:'error'});
=======
 const send=token=>fetch(target,{headers:{Authorization:'Bearer '+token,Accept:'application/json'},signal:AbortSignal.timeout(20000),redirect:'error'});
 let r=await send(accessToken);
 if(r.status===401&&env.FORD_TOKEN_STORE){try{const renewed=await env.FORD_TOKEN_STORE.access({force:true,rejectedToken:accessToken});r=await send(renewed)}catch(error){return json({error:error.message,reconnectRequired:error.code==='reconnect_required'},error.code==='reconnect_required'?401:503)}}
>>>>>>> 672bd30 (ui changes)
 if(!r.ok){const limited=r.status===429;return json({error:limited?'Ford rate limit reached. Wait at least a minute before refreshing this endpoint.':`Ford returned HTTP ${r.status}. Check consent and endpoint availability.`},[401,403,404,429].includes(r.status)?r.status:502,limited?{'Retry-After':String(Math.min(3600,Math.max(60,Number(r.headers.get('retry-after'))||60)))}:{})}
 const text=await r.text();if(text.length>2000000)return json({error:'Response exceeds display limit'},502);try{return json(JSON.parse(text))}catch{return json({error:'Ford returned a non-JSON response. Check the API base URL.'},502)}
}
if(path==='/assets/dashboard.js')return new Response(DASHBOARD_SCRIPT,{headers:{'content-type':'text/javascript; charset=utf-8','cache-control':'no-store','x-content-type-options':'nosniff'}});
if(path.startsWith('/api/'))return json({error:'Not found'},404);
if(path!=='/'&&path!=='/index.html')return new Response('Not found',{status:404});
return new Response(HTML,{headers:{'content-type':'text/html; charset=utf-8','cache-control':'no-store','x-content-type-options':'nosniff','referrer-policy':'same-origin','content-security-policy':"default-src 'self'; script-src 'self'; script-src-attr 'none'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; img-src 'self' data:; connect-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'self' https://chatgpt.com https://*.chatgpt.com"}})
}
export default {async fetch(request,env){try{return await handler(request,env)}catch{return json({error:'The Ford service could not complete this request. Check server configuration and try again.'},502)}}};
