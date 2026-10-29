# FordMetrics

Private vehicle dashboard with explicitly labeled demonstration data, searchable metrics, unit switching, CSV export, charging, departure schedules, tire pressures and vehicle health.

## Run

No package installation required. Node 22+:

```
node scripts/build-dashboard.mjs
node --test scripts/server.test.mjs
node scripts/preview-dashboard.mjs
```

Open http://localhost:3000. Local preview does not load .env automatically; supply environment variables through your shell or `node --env-file=.env scripts/preview-dashboard.mjs`. Do not commit secrets.

## Ford connection

Register this exact redirect URI in the Ford developer portal:
https://fordmetrics-garage-1029.poeticring513.chatgpt.site/api/ford/callback

Hosted runtime secrets must include the names in .env.example. The client ID and secret stay on the server. Authorization uses state, PKCE S256, a ten-minute encrypted HttpOnly state cookie, and an encrypted HttpOnly SameSite=Lax session cookie. Sessions expire after at most one hour; reconnect afterward. Tokens larger than cookie storage limits are rejected safely. Refresh tokens are not stored.

The Ford authorization URL, token URL, API base URL and scopes must come from this application's official Ford developer documentation. No undocumented endpoints are assumed. Optional Ford query parameters, vehicle selection, headers and authentication-specific parameters must be finalized against its OpenAPI contract. The API explorer currently performs an allowlisted GET to the eight supplied endpoint paths; endpoints that need additional parameters will return a clear Ford error.

Until a successful authorization, the entire dashboard uses demo data. After authorization, original Ford JSON is available in All metrics; overview cards remain clearly labeled demo until the actual response schema is mapped. Sample efficiency history is illustrative; the supplied API description does not establish a historical trips endpoint. Schedules are read-only. No remote vehicle commands are implemented.

The new dependency-free entry is worker/dashboard.js, generated from web/index.html and worker/dashboard-server.js. The previous framework starter files are retained unused; they are not packaged into the deployment. scripts/build-dashboard.mjs packages only the generated Worker and .openai/hosting.json.
