import http from 'node:http';
import { timingSafeEqual, createHash } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import worker from '../worker/dashboard.js';

export function validateEnvironment(env) {
  if (!env.DASHBOARD_PASSWORD || env.DASHBOARD_PASSWORD.length < 16) {
    throw new Error('Set DASHBOARD_PASSWORD to at least 16 characters before starting.');
  }
  const origin = new URL(env.APP_ORIGIN || 'http://localhost:3000');
  if (origin.pathname !== '/' || origin.search || origin.hash || origin.username || origin.password) {
    throw new Error('APP_ORIGIN must be an origin, such as https://ford.gmadi.me, without a path.');
  }
  if (origin.protocol !== 'https:' && !(origin.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(origin.hostname))) {
    throw new Error('APP_ORIGIN must use HTTPS, except for localhost development.');
  }
  if (!env.SESSION_KEY || env.SESSION_KEY.length < 32) {
    throw new Error('Set a stable SESSION_KEY of at least 32 characters.');
  }
  if (env.FORD_REDIRECT_URI && env.FORD_REDIRECT_URI !== `${origin.origin}/api/ford/callback`) {
    throw new Error('FORD_REDIRECT_URI must equal APP_ORIGIN + /api/ford/callback.');
  }
  return origin.origin;
}

function equal(a, b) {
  const hash = value => createHash('sha256').update(value).digest();
  return timingSafeEqual(hash(a), hash(b));
}

export function createDashboardServer(env = process.env) {
  const origin = validateEnvironment(env);
  const username = env.DASHBOARD_USER || 'admin';
  return http.createServer(async (req, res) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'no-store');
    if (req.url === '/healthz' && (req.method === 'GET' || req.method === 'HEAD')) {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(req.method === 'HEAD' ? undefined : '{"status":"ok"}');
      return;
    }
    const authorization = req.headers.authorization || '';
    const credentials = /^Basic /i.test(authorization) ? Buffer.from(authorization.slice(6), 'base64').toString('utf8') : '';
    const expected = `${username}:${env.DASHBOARD_PASSWORD}`;
    if (!equal(credentials, expected)) {
      res.writeHead(401, { 'WWW-Authenticate': 'Basic realm="FordMetrics", charset="UTF-8"' });
      res.end('Sign in with your dashboard username and password.');
      return;
    }
    if (!['GET', 'HEAD', 'POST'].includes(req.method)) {
      res.writeHead(405, { Allow: 'GET, HEAD, POST' });res.end('Method not allowed');return;
    }
    // Use the configured external origin, never client-supplied forwarding headers.
    // This keeps HTTPS cookies and Origin checks correct behind Cloudflare Tunnel.
    let target;
    try {
      if (!req.url.startsWith('/') || req.url.startsWith('//')) throw new Error('Invalid request target');
      target = new URL(req.url, origin);
      if (target.origin !== origin) throw new Error('Invalid origin');
    } catch { res.writeHead(400); res.end('Invalid request target'); return; }
    if (req.method === 'POST' && req.headers.origin !== origin) {
      res.writeHead(403);res.end('Origin mismatch');return;
    }
    try {
      const headers = new Headers();
      for (const [name, value] of Object.entries(req.headers)) {
        if (value !== undefined && !['authorization', 'host', 'content-length', 'transfer-encoding'].includes(name)) {
          headers.set(name, Array.isArray(value) ? value.join(', ') : value);
        }
      }
      const request = new Request(target, { method: req.method === 'HEAD' ? 'GET' : req.method, headers });
      const response = await worker.fetch(request, {
        ...env,
        FORD_REDIRECT_URI: env.FORD_REDIRECT_URI || `${origin}/api/ford/callback`,
      });
      res.statusCode = response.status;
      for (const [name, value] of response.headers) if (name !== 'set-cookie') res.setHeader(name, value);
      const cookies = response.headers.getSetCookie();
      if (cookies.length) res.setHeader('Set-Cookie', cookies);
      res.end(req.method === 'HEAD' ? undefined : Buffer.from(await response.arrayBuffer()));
    } catch {
      res.writeHead(500, { 'Content-Type': 'application/json' });
      res.end('{"error":"The dashboard could not complete this request."}');
    }
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const port = Number(process.env.PORT || 3000);
    if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('PORT must be between 1 and 65535.');
    const server = createDashboardServer();
    server.requestTimeout = 30000;
    server.headersTimeout = 10000;
    server.listen(port, process.env.HOST || '0.0.0.0', () => console.log(`FordMetrics listening on port ${port}. External origin: ${process.env.APP_ORIGIN || 'http://localhost:3000'}`));
    for (const signal of ['SIGTERM', 'SIGINT']) process.on(signal, () => {
      server.close(() => process.exit(0));
      setTimeout(() => process.exit(0), 10000).unref();
    });
  } catch (error) { console.error(error.message);process.exit(1); }
}
