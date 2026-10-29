# FordMetrics for Docker & Unraid

A personal Ford vehicle dashboard, packaged as a dependency-free Node container for Unraid and Cloudflare Tunnel. Includes sample battery/range, tire pressure, health, charging and departure displays, metric search, unit switching, and CSV export.

**Live Ford data is not connected yet.** Ford's authorization URL, token URL, API base URL, OAuth scopes and response schema are still needed. After authorization, All metrics can display original Ford JSON; overview cards remain clearly labeled demo until the response schema is mapped. No vehicle control commands are sent.

## 1. Publish your image from GitHub

Put the **contents of this directory** at the root of your GitHub repository, including the hidden `.github` directory. Do not upload `.env` or real credentials.

The workflow `.github/workflows/container.yml` builds and tests on pull requests, and publishes on pushes to `main`/`master`, version tags and manual runs. It builds `linux/amd64` for Unraid and `linux/arm64`. It uses GitHub's built-in `GITHUB_TOKEN`; no Docker Hub account or Ford credentials are needed in GitHub.

After the first successful run, your image is:

```
ghcr.io/YOUR-LOWERCASE-GITHUB-NAME/YOUR-LOWERCASE-REPO:latest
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
| Repository | `ghcr.io/YOUR-LOWERCASE-GITHUB-NAME/YOUR-LOWERCASE-REPO:latest` |
| Network type | `Bridge` |
| Container port | `3000` TCP |
| Host port | `3000` TCP, or an available port you choose |
| WebUI | `http://[IP]:[PORT:3000]/` |
| Privileged | Off |
| Extra Parameters | `--read-only --cap-drop=ALL --security-opt=no-new-privileges` |

Use **Add another Path, Port, Variable, Label or Device → Variable** for each entry below. The supplied `unraid/fordmetrics.xml` is an optional reusable template with the same fields; change its image repository before using it. No appdata volume is needed. The image runs as the non-root `node` user.

| Environment variable | Value |
| --- | --- |
| `APP_ORIGIN` | `https://ford.gmadi.me` |
| `DASHBOARD_USER` | Your chosen username; default `admin` |
| `DASHBOARD_PASSWORD` | A unique password of at least 16 characters |
| `SESSION_KEY` | Generate once using `openssl rand -hex 32` |
| `FORD_CLIENT_ID` | Your Ford client ID |
| `FORD_CLIENT_SECRET` | Your Ford client secret |
| `FORD_AUTH_URL` | Authorization endpoint from Ford documentation |
| `FORD_TOKEN_URL` | Token endpoint from Ford documentation |
| `FORD_API_BASE_URL` | API base URL from Ford documentation |
| `FORD_SCOPES` | Exact OAuth scopes permitted by Ford |
| `FORD_REDIRECT_URI` | `https://ford.gmadi.me/api/ford/callback` |

You can leave Ford values blank to run the demo; `DASHBOARD_PASSWORD` and `SESSION_KEY` are required even in demo mode. Store credentials only in your Unraid container settings or local `.env`. The values stored on the previous hosted Site do not transfer to Unraid.

Keep `SESSION_KEY` stable across container updates. Existing browser-held Ford sessions remain usable until their expiry (at most one hour). Changing the key invalidates all Ford sessions. Reconnect through the dashboard afterward. The dashboard password uses your browser's HTTP Basic sign-in prompt; Ford Disconnect clears the Ford session but does not clear the browser's saved dashboard login.

For a quick LAN preview while `APP_ORIGIN` is the public HTTPS address, the dashboard loads but Secure Ford cookies require visiting the HTTPS domain. For localhost-only development, use `APP_ORIGIN=http://localhost:3000`. Live Ford authorization requires an HTTPS callback.

## 3. Route Cloudflare Tunnel

In your existing tunnel, add a published application route:

| Field | Value |
| --- | --- |
| Hostname | `ford.gmadi.me` |
| Service type | HTTP |
| Service URL | `http://YOUR-UNRAID-LAN-IP:3000` |

Use the host port you chose above. If cloudflared is itself a Docker container, `localhost` refers to that container, not your Unraid host. Use the Unraid LAN IP, or put both containers on the same user-defined network and use `http://fordmetrics:3000`.

The application uses `APP_ORIGIN` to reconstruct the external HTTPS URL. It does not trust incoming forwarding headers for cookie security or request-origin checks. You can leave Cloudflare's origin Host Header setting at its default. Do not add a cache-everything rule for the application; pages and API responses send `Cache-Control: no-store`.

The built-in password protects both the dashboard and Ford callback/API routes. Only `/healthz` is public, and it returns `{"status":"ok"}` without configuration or vehicle data. Cloudflare Access can be added separately; ensure your browser can return through it during Ford authorization.

## 4. Update Ford's redirect URI

Replace or add the previous hosted callback in Ford's account linking settings with this **exact** value:

```
https://ford.gmadi.me/api/ford/callback
```

Visit `https://ford.gmadi.me`, sign in using your dashboard username and password, then select **Connection → Continue with Ford** after the missing Ford endpoints and scopes are configured. Vehicle/account consent happens on Ford's own site. There is no ChatGPT sign-in requirement for this Docker deployment.

## Alternative: Docker Compose

Copy `.env.example` to `.env`, fill in your private values, and set `FORDMETRICS_IMAGE` to your published GHCR image. Then run:

```sh
docker compose pull
docker compose up -d --no-build
```

To build on the server directly from this source instead:

```sh
docker compose up -d --build
```

For updates from GHCR:

```sh
docker compose pull
docker compose up -d --no-build
```

Compose is optional; standard Unraid Add Container works without it. The app listens on `0.0.0.0:3000` inside the container. The host port mapping defaults to `3000:3000`.

## Build and verify locally

Docker:

```sh
docker build -t fordmetrics:local .
docker run -d --name fordmetrics --env-file .env -p 3000:3000 --read-only --cap-drop=ALL --security-opt=no-new-privileges fordmetrics:local
```

Node 24+, with no package installation:

```sh
node scripts/build-dashboard.mjs --selfhost
node --test scripts/server.test.mjs scripts/selfhost.test.mjs
node --env-file=.env scripts/selfhost-server.mjs
```

The Docker build performs the worker tests; GitHub Actions additionally runs real local HTTP integration tests for password authentication, HTTPS cookies, CSRF protection, and a mocked Ford authorization roundtrip. Docker itself is not installed in the authoring environment, so the initial image build must be verified by GitHub Actions or your Unraid Docker engine.

## Source layout

- `web/index.html`: dashboard interface.
- `worker/dashboard-server.js`: Ford OAuth and allowlisted API proxy.
- `worker/dashboard.js`: generated application; rebuilt during Docker image creation.
- `scripts/selfhost-server.mjs`: password-protected Node HTTP adapter.
- `Dockerfile`: two-stage build; runtime has no third-party Node dependencies.
- `compose.yaml`: optional server configuration.
- `.github/workflows/container.yml`: test and publish to GHCR.
- `unraid/fordmetrics.xml`: optional Unraid template.

The initial framework starter files are retained unused. The `.dockerignore` allowlist excludes these, all local environment files, Git/Sites state, and other unrelated source from Docker builds. `--selfhost` builds require no Sites identity or hosting configuration.

## References

- [GitHub: Publishing Docker images](https://docs.github.com/en/actions/tutorials/publish-packages/publish-docker-images)
- [Unraid: Managing and customizing containers](https://docs.unraid.net/go/docker-management/)
- [Cloudflare: Set up a Tunnel](https://developers.cloudflare.com/tunnel/get-started/)
