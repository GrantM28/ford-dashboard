import http from 'node:http';
import { pathToFileURL } from 'node:url';
import { createAuth, passwordRecord } from './dashboard-auth.mjs';
import worker from '../worker/dashboard.js';
import { createFordTokenStore } from './ford-token-store.mjs';

export function validateEnvironment(env) {
  passwordRecord(env);
  const origin = new URL(env.APP_ORIGIN || 'http://localhost:3021');
  if (origin.pathname !== '/' || origin.search || origin.hash || origin.username || origin.password) throw new Error('APP_ORIGIN must be an origin, such as https://ford.gmadi.me, without a path.');
  if (origin.protocol !== 'https:' && !(origin.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(origin.hostname))) throw new Error('APP_ORIGIN must use HTTPS, except for localhost development.');
  if (!env.SESSION_KEY || env.SESSION_KEY.length < 32) throw new Error('Set a stable SESSION_KEY of at least 32 characters.');
  if (env.FORD_REDIRECT_URI && env.FORD_REDIRECT_URI !== `${origin.origin}/api/ford/callback`) throw new Error('FORD_REDIRECT_URI must equal APP_ORIGIN + /api/ford/callback.');
  if (env.DASHBOARD_USER && (env.DASHBOARD_USER.length > 128 || /[\x00-\x1f]/.test(env.DASHBOARD_USER))) throw new Error('DASHBOARD_USER must be at most 128 printable characters.');
  return origin.origin;
}
function policy() {
  return "default-src 'none'; script-src 'self'; script-src-attr 'none'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; connect-src 'self'; frame-src https://www.openstreetmap.org; base-uri 'none'; form-action 'self'; frame-ancestors 'none'; object-src 'none'";
}
export function createDashboardServer(env = process.env, options = {}) {
  const origin = validateEnvironment(env);
  const auth = createAuth(env, origin, options.now || Date.now);
  const fordStore = options.fordTokenStore || createFordTokenStore({...env,APP_ORIGIN:origin},{now:options.now||Date.now});
  const server = http.createServer(async (req, res) => {
    const json = (data, status = 200) => { res.writeHead(status, {'Content-Type':'application/json'});res.end(JSON.stringify(data)); };
    res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('Cache-Control','no-store');
    res.setHeader('X-Frame-Options','DENY');res.setHeader('Referrer-Policy','same-origin');
    res.setHeader('Permissions-Policy','camera=(), microphone=(), geolocation=(), payment=(), usb=()');
    res.setHeader('Content-Security-Policy',policy());
    if (origin.startsWith('https:')) res.setHeader('Strict-Transport-Security','max-age=31536000');
    try {
      let target;
      try { if (!req.url.startsWith('/') || req.url.startsWith('//')) throw Error();target = new URL(req.url,origin);if (target.origin !== origin) throw Error(); }
      catch { json({error:'Invalid request target'},400);return; }
      const path = target.pathname;
      if (!['GET','HEAD','POST'].includes(req.method)) { res.setHeader('Allow','GET, HEAD, POST');json({error:'Method not allowed'},405);return; }
      if (path === '/favicon.ico' && ['GET','HEAD'].includes(req.method)) { res.writeHead(204);res.end();return; }
      if (path === '/healthz' && ['GET','HEAD'].includes(req.method)) { json({status:'ok'});return; }
      if (req.method === 'POST' && req.headers.origin !== origin) { json({error:'Origin mismatch'},403);return; }
      const documentNavigation = req.method === 'GET' && ['/', '/login'].includes(path) && req.headers['sec-fetch-mode'] === 'navigate' && req.headers['sec-fetch-dest'] === 'document';
      if (req.headers['sec-fetch-site'] === 'cross-site' && path !== '/api/ford/callback' && !documentNavigation) { json({error:'Cross-site request blocked'},403);return; }
      const session = auth.session(req);
      if (path === '/login') {
        if (req.method === 'POST') { await auth.login(req,res);return; }
        if (session) { res.writeHead(303,{Location:'/'});res.end();return; }
        auth.page(res, '', 200, 0, req);return;
      }
      if (!session) {
        if (path.startsWith('/api/')) { json({error:'Your session expired. Please sign in again.',login:'/login'},401);return; }
        res.writeHead(303,{Location:'/login'});res.end();return;
      }
      if (req.method === 'POST' && !auth.validCsrf(req,session)) { json({error:'Security token missing or expired. Reload the dashboard.'},403);return; }
      if (path === '/api/auth/session' && req.method === 'GET') { json({username:session.username,csrf:session.csrf,expires:session.expires,idleMinutes:30});return; }
      if (path === '/api/auth/logout' && req.method === 'POST') {
        auth.revoke(req);res.setHeader('Set-Cookie',auth.clear());res.setHeader('Clear-Site-Data','"cache", "storage"');json({signedOut:true});return;
      }
      if (path.startsWith('/api/auth/')) { json({error:'Not found'},404);return; }
      if (path === '/api/ford/connect' && (req.headers['sec-fetch-site'] === 'cross-site' || req.headers.origin && req.headers.origin !== origin)) { json({error:'Origin mismatch'},403);return; }
      const headers = new Headers();
      for (const [name,value] of Object.entries(req.headers)) if (value !== undefined && !['authorization','host','content-length','transfer-encoding'].includes(name)) headers.set(name,Array.isArray(value)?value.join(', '):value);
      const request = new Request(target,{method:req.method==='HEAD'?'GET':req.method,headers});
      const response = await worker.fetch(request,{...env,FORD_TOKEN_STORE:fordStore,FORD_REDIRECT_URI:env.FORD_REDIRECT_URI || `${origin}/api/ford/callback`});
      const body = Buffer.from(await response.arrayBuffer());
      res.statusCode=response.status;
      for (const [name,value] of response.headers) if (!['set-cookie','content-security-policy','referrer-policy','cache-control'].includes(name)) res.setHeader(name,value);
      if (response.headers.get('content-type')?.includes('text/html')) res.setHeader('Content-Security-Policy',policy(body.toString('utf8')));
      const cookies=response.headers.getSetCookie();if(cookies.length)res.setHeader('Set-Cookie',cookies);
      res.end(req.method==='HEAD'?undefined:body);
    } catch { if (!res.headersSent) json({error:'The dashboard could not complete this request.'},500);else res.end(); }
  });
  server.requestTimeout=15000;server.headersTimeout=10000;server.maxHeadersCount=60;server.timeout=20000;
  return server;
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const port=Number(process.env.PORT||3021);if(!Number.isInteger(port)||port<1||port>65535)throw Error('PORT must be between 1 and 65535.');
    const server=createDashboardServer();
    server.listen(port,process.env.HOST||'0.0.0.0',()=>console.log(`FordMetrics listening on port ${port}. External origin: ${process.env.APP_ORIGIN||'http://localhost:3021'}`));
    for(const signal of ['SIGTERM','SIGINT'])process.on(signal,()=>{server.close(()=>process.exit(0));setTimeout(()=>process.exit(0),10000).unref();});
  }catch(error){console.error(error.message);process.exit(1);}
}
