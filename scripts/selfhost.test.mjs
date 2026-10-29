import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createDashboardServer, validateEnvironment } from './selfhost-server.mjs';
const env = {
  APP_ORIGIN: 'https://ford.gmadi.me', DASHBOARD_USER: 'admin',
  DASHBOARD_PASSWORD: 'test-password-only-12345', SESSION_KEY: 'test'.repeat(16),
  FORD_CLIENT_ID: 'test-client', FORD_CLIENT_SECRET: 'test-secret',
  FORD_AUTH_URL: 'https://ford.test/authorize', FORD_TOKEN_URL: 'https://ford.test/token',
  FORD_API_BASE_URL: 'https://ford.test', FORD_SCOPES: 'test-scope',
};
const auth = { Authorization: 'Basic ' + Buffer.from(`admin:${env.DASHBOARD_PASSWORD}`).toString('base64') };
let server, base;
const networkFetch = globalThis.fetch;
before(async () => {
  server = createDashboardServer(env); server.listen(0, '127.0.0.1'); await once(server, 'listening');
  base = `http://127.0.0.1:${server.address().port}`;
  globalThis.fetch = async (input, options) => {
    if (String(input) === env.FORD_TOKEN_URL) {
      assert.equal(options.body.get('client_secret'), env.FORD_CLIENT_SECRET);
      assert.equal(options.body.get('redirect_uri'), env.APP_ORIGIN + '/api/ford/callback');
      return Response.json({ access_token: 'mock-access-token', expires_in: 1800 });
    }
    if (String(input) === 'https://ford.test/v1/garage') {
      assert.equal(options.headers.Authorization, 'Bearer mock-access-token');
      return Response.json({ vehicles: [{ model: 'Test Ford' }] });
    }
    return networkFetch(input, options);
  };
});
after(async () => { globalThis.fetch = networkFetch; if (server) { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); } });
test('startup requires a strong dashboard password, session key and correct origin', () => {
  assert.throws(() => validateEnvironment({}), /DASHBOARD_PASSWORD/);
  assert.throws(() => validateEnvironment({ ...env, SESSION_KEY: '' }), /SESSION_KEY/);
  assert.throws(() => validateEnvironment({ ...env, APP_ORIGIN: 'http://ford.gmadi.me' }), /HTTPS/);
  assert.throws(() => validateEnvironment({ ...env, FORD_REDIRECT_URI: 'https://old.test/callback' }), /FORD_REDIRECT_URI/);
});
test('healthcheck works without authentication and reveals no configuration', async () => {
  const r = await fetch(base + '/healthz'); assert.equal(r.status, 200); assert.deepEqual(await r.json(), { status: 'ok' });
});
test('dashboard and all Ford routes require the dashboard password', async () => {
  for (const path of ['/', '/api/ford/status', '/api/ford/connect', '/api/ford/callback', '/api/ford/data/garage']) {
    const r = await fetch(base + path); assert.equal(r.status, 401); assert.ok(r.headers.get('www-authenticate').startsWith('Basic '));
  }
  const r = await fetch(base, { headers: { Authorization: 'Basic ' + Buffer.from('admin:wrong').toString('base64') } });
  assert.equal(r.status, 401);
});
test('authenticated dashboard renders; HEAD returns no body', async () => {
  let r = await fetch(base, { headers: auth }); assert.equal(r.status, 200); assert.ok((await r.text()).includes('Your car, in focus.'));
  r = await fetch(base, { method: 'HEAD', headers: auth }); assert.equal(r.status, 200); assert.equal(await r.text(), '');
});
test('Cloudflare external origin controls CSRF and secure cookies', async () => {
  let r = await fetch(base + '/api/ford/disconnect', { method: 'POST', headers: { ...auth, Origin: 'https://evil.test' } }); assert.equal(r.status, 403);
  r = await fetch(base + '/api/ford/disconnect', { method: 'POST', headers: { ...auth, Origin: env.APP_ORIGIN, 'X-Forwarded-Proto': 'http', 'X-Forwarded-Host': 'evil.test' } });
  assert.equal(r.status, 200); assert.ok(r.headers.get('set-cookie').includes('Secure'));
});
test('OAuth roundtrip preserves both cookies and authorizes only the allowlisted Ford request', async () => {
  let r = await fetch(base + '/api/ford/connect', { headers: auth, redirect: 'manual' }); assert.equal(r.status, 302);
  const location = new URL(r.headers.get('location')); const oauth = r.headers.getSetCookie()[0].split(';')[0];
  assert.equal(location.searchParams.get('redirect_uri'), env.APP_ORIGIN + '/api/ford/callback');
  r = await fetch(base + '/api/ford/callback?state=' + location.searchParams.get('state') + '&code=mock-code', { headers: { ...auth, Cookie: oauth }, redirect: 'manual' });
  assert.equal(r.status, 302); assert.equal(r.headers.get('location'), '/#metrics');
  const cookies = r.headers.getSetCookie(); assert.equal(cookies.length, 2); assert.ok(cookies.every(c => c.includes('Secure') && c.includes('HttpOnly')));
  const session = cookies.find(c => c.startsWith('ford_session=')).split(';')[0];
  assert.ok(!session.includes('mock-access-token'));
  r = await fetch(base + '/api/ford/data/garage', { headers: { ...auth, Cookie: session } });
  assert.equal(r.status, 200); assert.equal((await r.json()).vehicles[0].model, 'Test Ford');
});
