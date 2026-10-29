# FordMetrics for Docker & Unraid

A personal Ford vehicle dashboard, packaged as a dependency-free Node container for Unraid and Cloudflare Tunnel. The dashboard automatically fetches your linked vehicle’s garage, telemetry and health responses. It displays actual Ford battery/range, tire pressures, reported warnings, vehicle identity and schedules, with searchable readings, unit conversion, and CSV/JSON exports.

**Dashboard cards now use fetched Ford data.** No demo readings are displayed, including before connecting. Missing values are marked unavailable. Overview, vehicle, health, charging and location views share the same selected-vehicle snapshot. Every reading retains its Ford update time; fetching a cached response does not make it current.

## 1. Publish your image from GitHub

Put the **contents of this directory** at the root of your GitHub repository, including the hidden `.github` directory. Do not upload `.env` or real credentials.

The workflow `.github/workflows/container.yml` builds and tests on pull requests, and publishes on pushes to `main`/`master`, version tags and manual runs. It builds `linux/amd64` for Unraid and `linux/arm64`. It uses GitHub's built-in `GITHUB_TOKEN`; no Docker Hub account or Ford credentials are needed in GitHub.

Repository: https://github.com/GrantM28/ford-dashboard

After the first successful run, your image is:

```
ghcr.io/grantm28/ford-dashboard:latest
```

GitHub packages initially follow GitHub's package visibility rules. For unauthenticated pulls, open the package's settings on GitHub and make the **container package** public. The image contains application code only. Keep the package private instead if you prefer, and log in to GHCR on Unraid with a GitHub token with `read:packages` (and organization SSO authorization if required):

```sh
printf '%s' "$GHCR_TOKEN" | docker login ghcr.io -u YOUR-GITHUB-NAME --password-stdin
```

Then pull the image using Docker or the Unraid Repository field. Update by pulling `latest` and recreating the container. The workflow also publishes commit tags for pinned rollbacks.

## 2. Install in the Unraid UI

Go to **Docker → Add Container**, enable Advanced View if necessary, and enter:

| Field | Value |
| --- | --- |
| Name | `fordmetrics` |
| Repository | `ghcr.io/grantm28/ford-dashboard:latest` |
| Network type | `Bridge` |
| Container port | `3021` TCP |
| Host port | `3021` TCP, or an available port you choose |
| WebUI | `http://[IP]:[PORT:3021]/` |
| Privileged | Off |
| Extra Parameters | `--read-only --cap-drop=ALL --security-opt=no-new-privileges` |

Use **Add another Path, Port, Variable, Label or Device → Variable** for each entry below. The supplied `unraid/fordmetrics.xml` is an optional reusable template with the same fields; change its image repository before using it. Add a read/write Path mapping from `/mnt/user/appdata/fordmetrics` on Unraid to `/data` in the container. This preserves your encrypted Ford authorization across updates. The directory must be writable by UID 1000 (the container’s node user). The image runs as the non-root `node` user.

| Environment variable | Value |
| --- | --- |
| `APP_ORIGIN` | `https://ford.gmadi.me` |
| `DASHBOARD_USER` | Your chosen username; default `admin` |
| `DASHBOARD_PASSWORD` | A unique password of at least 16 characters, or use the hash below |
| `DASHBOARD_PASSWORD_HASH` | Optional scrypt hash generated using `scripts/hash-password.mjs`; takes precedence |
| `SESSION_KEY` | Generate once using `openssl rand -hex 32` |
| `FORD_CLIENT_ID` | Your Ford client ID |
| `FORD_CLIENT_SECRET` | Your Ford client secret |
| `FORD_AUTH_URL` | `https://api.vehicle.ford.com/fcon-public/v1/auth/init` |
| `FORD_TOKEN_URL` | `https://api.vehicle.ford.com/dah2vb2cprod.onmicrosoft.com/oauth2/v2.0/token?p=B2C_1A_FCON_AUTHORIZE` |
| `FORD_API_BASE_URL` | `https://api.vehicle.ford.com/fcon-query` |
| `FORD_SCOPES` | Your client ID followed by ` offline_access openid`, matching Ford’s Postman collection |
| `FORD_REDIRECT_URI` | `https://ford.gmadi.me/api/ford/callback` |

You can leave Ford values blank to run the demo; a dashboard password (plaintext or hash) and `SESSION_KEY` are required even in demo mode. Store credentials only in your Unraid container settings or local `.env`. The values stored on the previous hosted Site do not transfer to Unraid.

Keep `SESSION_KEY` stable across container updates. Signing out revokes this browser's dashboard session; your encrypted Ford authorization remains saved on the server. Dashboard sessions are held in server memory and end on container restart, after 30 minutes idle, or after eight hours total. Re-sign in after updating the container. Change the dashboard password/hash in Unraid and restart the container to revoke every dashboard session. Ford access tokens renew automatically using the refresh token, following the Refresh Token Exchange in Ford’s supplied Postman collection. Tokens are encrypted with AES-256-GCM in `/data/ford-connection.enc`, bound to SESSION_KEY, your app origin, and client ID. Keep the `/data` volume and SESSION_KEY stable. Existing installations must authorize Ford once after this update because older versions did not save refresh tokens. Explicit Ford Disconnect deletes the saved connection; revoked or expired Ford grants can still require reconnecting. Temporary Ford renewal failures retain your saved connection. A changed encryption key cannot decrypt the old connection.

The app now has a dedicated `/login` screen rather than a browser Basic Auth prompt. Ten failed attempts within 15 minutes trigger a global cooldown, suitable for this single-owner dashboard; the limiter never trusts client-provided IP headers. Only four password checks run concurrently. Session identifiers and CSRF tokens are not stored in localStorage. Use your password manager's normal username/password autofill on the sign-in screen.

For password storage without a plaintext environment value, generate a scrypt hash using a local terminal:

```sh
read -rs -p "Dashboard password: " FORDMETRICS_PASSWORD
printf '%s' "$FORDMETRICS_PASSWORD" | node scripts/hash-password.mjs
unset FORDMETRICS_PASSWORD
```

Copy the generated hash into `DASHBOARD_PASSWORD_HASH` and leave `DASHBOARD_PASSWORD` empty. In a Compose `.env` file, wrap the hash in single quotes to preserve its `$` characters. In the Unraid UI paste the hash directly. The hash generator is also included in the image: pipe the password into `docker run --rm -i --entrypoint node ghcr.io/grantm28/ford-dashboard:latest scripts/hash-password.mjs` instead of invoking local Node.

When `APP_ORIGIN` is the public HTTPS address, sign in at that HTTPS domain. LAN HTTP visits cannot use Secure cookies. For localhost development use `APP_ORIGIN=http://localhost:3021`; Ford live authorization still requires an HTTPS callback. Access through Cloudflare Tunnel uses the public HTTPS origin even though the local service uses HTTP.

## 3. Route Cloudflare Tunnel

In your existing tunnel, add a published application route:

| Field | Value |
| --- | --- |
| Hostname | `ford.gmadi.me` |
| Service type | HTTP |
| Service URL | `http://YOUR-UNRAID-LAN-IP:3021` |

Use the host port you chose above. If cloudflared is itself a Docker container, `localhost` refers to that container, not your Unraid host. Use the Unraid LAN IP, or put both containers on the same user-defined network and use `http://fordmetrics:3021`.

The application uses `APP_ORIGIN` to reconstruct the external HTTPS URL. It does not trust incoming forwarding headers for cookie security or request-origin checks. You can leave Cloudflare's origin Host Header setting at its default. Do not add a cache-everything rule for the application; pages and API responses send `Cache-Control: no-store`.

Dashboard sessions protect the dashboard and Ford callback/API routes. The login screen and `/healthz` are public; `/healthz` returns `{"status":"ok"}` without configuration or vehicle data. Cloudflare Access can be added separately; ensure your browser can return through it during Ford authorization.

## 4. Update Ford's redirect URI

Replace or add the previous hosted callback in Ford's account linking settings with this **exact** value:

```
https://ford.gmadi.me/api/ford/callback
```

Visit `https://ford.gmadi.me`, sign in using your dashboard username and password, then select **Connection → Continue with Ford** after the Ford credentials and request settings are configured. Vehicle/account consent happens on Ford's own site. There is no ChatGPT sign-in requirement for this Docker deployment.

## Alternative: Docker Compose

Copy `.env.example` to `.env`, fill in your private values, and set `FORDMETRICS_IMAGE` to your published GHCR image. Then run:

```sh
docker compose pull
docker compose up -d --no-build
```

To build on the server directly from this source instead (the image will be tagged with `FORDMETRICS_IMAGE`):

```sh
docker compose up -d --build
```

For updates from GHCR:

```sh
docker compose pull
docker compose up -d --no-build
```

Compose is optional; standard Unraid Add Container works without it. The app listens on `0.0.0.0:3021` inside the container. The host port mapping defaults to `3021:3021`.

## Build and verify locally

Docker:

```sh
docker build -t fordmetrics:local .
docker run -d --name fordmetrics --env-file .env -p 3021:3021 -v /mnt/user/appdata/fordmetrics:/data --read-only --cap-drop=ALL --security-opt=no-new-privileges fordmetrics:local
```

Node 24+, with no package installation:

```sh
node scripts/build-dashboard.mjs --selfhost
node --test scripts/server.test.mjs scripts/selfhost.test.mjs scripts/ford-data.test.mjs
node --env-file=.env scripts/selfhost-server.mjs
```

The Docker build performs the worker tests; GitHub Actions additionally runs real local HTTP integration tests for password authentication, HTTPS cookies, CSRF protection, and a mocked Ford authorization roundtrip. Docker itself is not installed in the authoring environment, so the initial image build must be verified by GitHub Actions or your Unraid Docker engine.

## Source layout

- `web/index.html`: dashboard shell and styling.
- `web/dashboard-ui.js`: live fetch lifecycle, views, search, exports, and connection controls.
- `web/ford-data.mjs`: pure Ford-response normalization and unit conversion.
- `worker/dashboard-server.js`: Ford OAuth and allowlisted API proxy.
- `worker/dashboard.js`: generated application; rebuilt during Docker image creation.
- `scripts/selfhost-server.mjs`: session-protected Node HTTP adapter.
- `scripts/dashboard-auth.mjs`: login, server-side sessions, throttling and CSRF protection.
- `scripts/hash-password.mjs`: optional scrypt password hash generator.
- `Dockerfile`: two-stage build; runtime has no third-party Node dependencies.
- `compose.yaml`: optional server configuration.
- `.github/workflows/container.yml`: test and publish to GHCR.
- `unraid/fordmetrics.xml`: optional Unraid template.

The initial framework starter files are retained unused. The `.dockerignore` allowlist excludes these, all local environment files, Git/Sites state, and other unrelated source from Docker builds. `--selfhost` builds require no Sites identity or hosting configuration.

## References

- [GitHub: Publishing Docker images](https://docs.github.com/en/actions/tutorials/publish-packages/publish-docker-images)
- [Unraid: Managing and customizing containers](https://docs.unraid.net/go/docker-management/)
- [Cloudflare: Set up a Tunnel](https://developers.cloudflare.com/tunnel/get-started/)

## Browser security

The self-hosted server sets a same-origin-script Content Security Policy, blocks inline event handlers and framing, sends HSTS on the configured HTTPS origin, disables unnecessary browser permissions, and uses a same-origin referrer policy and no-store responses. Dashboard fonts are local system fonts; no Google Fonts requests are made. Every state-changing authenticated request needs both the correct Origin and a session-bound CSRF token. Login forms have a separate short-lived signed CSRF token. OAuth state and PKCE remain enabled.

The built-in account is a single owner account. Public signup, password reset email, multiple users and built-in MFA are not implemented. To add MFA in front of this app, use a Cloudflare Access policy for your hostname and verify the browser can complete the Ford callback. See [OWASP session guidance](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html).

## Cloudflare and Ford troubleshooting

Dashboard JavaScript is served at `/assets/dashboard.js` with `data-cfasync="false"` so Rocket Loader skips it. The CSP permits same-origin JavaScript and blocks inline scripts. Cloudflare-injected analytics scripts may still be blocked; that does not prevent the dashboard's own script from running. Do not relax CSP to `unsafe-inline` to accommodate injected scripts. See [Cloudflare Rocket Loader exclusions](https://developers.cloudflare.com/speed/optimization/content/rocket-loader/ignore-javascripts/).

Connection failures now show the stage, safe OAuth error identifier, Azure B2C code, HTTP status when applicable, and correlation ID when Ford returns one. The same allowlisted identifiers appear in Unraid logs prefixed `[Ford OAuth]`. Raw provider descriptions, client secrets, tokens, and authorization codes are not logged or copied into diagnostic URLs.

### Authorization request audit and corrected entry flow

The original B2C discovery endpoint is a later stage of Ford's flow, not its account-linking entry point. A direct request to it returned `server_error / AADB2C90075` at `RESTApiCallForUserInfo` step 3. The earlier conclusion that Ford support was needed before verifying the initializer was premature.

The correct starting URL is `https://api.vehicle.ford.com/fcon-public/v1/auth/init`. It sets Ford's session and CSRF cookies and redirects the browser to Ford's consumer login at `login.ford.com`. Ford then owns its internal login callback at `/fcon-public/v1/auth/fma-callback`; our final registered callback stays `https://ford.gmadi.me/api/ford/callback`. These callbacks serve different stages and must not be substituted for each other.

Live unauthenticated checks using the app's public client ID, exact registered callback, original scopes, random state, S256 PKCE and `Accept-Language: en-US,en;q=0.9` returned a 302 redirect to the Ford login host, then HTTP 200 from that login page, instead of an immediate app error. No user credentials, vehicle consent or token exchange were submitted. Ford's initializer requires a supported browser language; without Accept-Language the server-side test returned `Invalid locale: _`. Real browsers send their language header during the redirect.

The app automatically migrates the previously recommended Ford B2C `B2C_1A_FCON_AUTHORIZE` authorization URLs to this initializer, including existing containers whose environment value still contains the old URL. Other custom authorization URLs are preserved. Prefer updating `FORD_AUTH_URL` to the initializer explicitly.

**Connection → Request details sent to Ford** shows the effective endpoint, configured endpoint, client ID, callback, scopes, token and API URLs, PKCE method, and incoming browser language. It never shows the client secret, authorization code, token, state or verifier. The secret is sent only in the server-side token POST, alongside the code, scopes, matching redirect URI and verifier. Final user login, consent, token issuance and live vehicle data require verification by the vehicle owner.

Sources: [Ford’s account-linking frontend](https://developer.ford.com/chunk-CMEZLF5K.js), [the Ford initializer](https://api.vehicle.ford.com/fcon-public/v1/auth/init), and [evcc’s FordConnect Query OAuth implementation](https://github.com/evcc-io/evcc/blob/master/vehicle/ford/query/oauth2.go), used as a reference and confirmed against the live Ford response.

## Live dashboard behavior

After a valid Ford session is detected, the app requests Garage, Telemetry and Health Alerts automatically. The Charging page additionally requests charge schedules, departure times and wallbox data. Fetching Telemetry or Garage in All metrics updates the same dashboard state immediately. A failed refresh keeps the last successful readings visible with the error. Explicit disconnect clears them and prevents late in-flight responses from restoring cleared data.

Requests to the same endpoint are separated by at least 60 seconds per browser tab. The proxy preserves Ford 429 responses and Retry-After. Reopening the page can still encounter Ford's server-side limits; use the displayed retry instructions. There is no unattended polling or fabricated trip history. Refresh requests a snapshot; it does not send a wake-up command to the vehicle.

Ford's displaySystemOfMeasure setting does not change the canonical metric payload units. The normalizer uses explicit per-reading units when available, otherwise known Ford field units: km for odometer/range, Celsius for temperatures and kPa for tire pressure. Imperial display converts these to mi, Fahrenheit and psi. Zero is a valid reading. The traction battery percentage and 12V battery percentage are distinct. Door, hood and tire warnings reflect reported status rather than inferred health. Unknown health responses are not treated as proof that every system is healthy.

A vehicle update older than 30 minutes is labeled last-known/stale. Each card/metric uses its own source timestamp as available; the time the API response was fetched is separate. Some vehicle records may update at different times. The app does not invent climate readings, charge targets or session history when Ford omits them. Unsupported schedule/wallbox response structures remain inspectable as original JSON, while known departure schedules can be read from telemetry's xevDepartureSchedulesSetting configuration.

The vehicle graphic is an illustration, not a live vehicle photo. Location maps use OpenStreetMap’s embedded map, which receives the reported coordinates when the map loads. Vehicle location remains behind dashboard authentication; the app does not call a geocoding service. Raw vehicle responses and selections remain in browser memory; the app does not persist a telemetry history or put vehicle readings in localStorage. Only the unit preference is stored locally. Automated tests and preview fixtures use synthetic identities and coordinates, never the owner's supplied VIN or location.

## Battery health and readable metrics

The dashboard uses Ford’s `xevBatteryCapacity` as usable capacity in **kWh**, distinct from the state-of-charge percentage. Estimated state of health is `reported capacity / new capacity × 100`: **89.9 / 91 × 100 = 98.8%**. The new-capacity baseline defaults to 91 kWh; optionally set `FORD_NEW_BATTERY_CAPACITY_KWH` for another vehicle. This capacity-based estimate is not a battery diagnostic test. Missing capacity remains unavailable.

Metrics use readable names, explicit converted units, category filters, search, and per-reading Ford timestamps. Original JSON is available in a collapsed inspector. Dashboard login remains separate from Ford authorization.

Prepare the Unraid appdata directory before the first launch:

```sh
mkdir -p /mnt/user/appdata/fordmetrics
chown 1000:1000 /mnt/user/appdata/fordmetrics
chmod 700 /mnt/user/appdata/fordmetrics
```

In the container editor add a Path: host `/mnt/user/appdata/fordmetrics`, container `/data`, access Read/Write. Keep host and container port 3021 and all existing credentials. Update the image, then authorize Ford once to save a refresh token. Connection settings will confirm that encrypted persistent storage and automatic renewal are active.

The UI uses larger text, high-contrast neutral colors, compact vehicle status, and readable metrics. Location includes an interactive OpenStreetMap marker, zoom controls, source timestamp, coordinates, and an external full-map link. The map also appears on Overview.
