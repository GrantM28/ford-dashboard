# syntax=docker/dockerfile:1
FROM node:24-alpine AS build
WORKDIR /app
COPY package.json ./
<<<<<<< HEAD
COPY web/index.html web/ford-data.mjs web/dashboard-ui.js ./web/
=======
COPY web/index.html web/ford-data.mjs web/dashboard-ui.js web/dashboard.css ./web/
>>>>>>> 672bd30 (ui changes)
COPY worker/dashboard-server.js worker/dashboard-server.js
COPY scripts/build-dashboard.mjs scripts/build-dashboard.mjs
RUN node scripts/build-dashboard.mjs --selfhost
COPY scripts/server.test.mjs scripts/ford-data.test.mjs ./scripts/
COPY scripts/fixtures/ford.mjs scripts/fixtures/ford.mjs
RUN node --test scripts/server.test.mjs scripts/ford-data.test.mjs

FROM node:24-alpine AS runtime
ENV NODE_ENV=production HOST=0.0.0.0 PORT=3021 DATA_DIR=/data
WORKDIR /app
COPY --from=build --chown=node:node /app/package.json ./package.json
COPY --from=build --chown=node:node /app/worker/dashboard.js ./worker/dashboard.js
COPY --chown=node:node scripts/selfhost-server.mjs scripts/dashboard-auth.mjs scripts/hash-password.mjs scripts/ford-token-store.mjs ./scripts/
RUN mkdir -p /data && chown node:node /data
VOLUME ["/data"]
USER node
EXPOSE 3021
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 CMD node -e "fetch('http://127.0.0.1:'+process.env.PORT+'/healthz').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "scripts/selfhost-server.mjs"]
