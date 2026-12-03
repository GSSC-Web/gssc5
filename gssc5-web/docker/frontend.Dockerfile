# Angular CLI rejects Bun's Node 24.3 compatibility. This Node is only for `ng build`.
FROM node:22.22.3-bookworm-slim AS node

FROM oven/bun:1.3.14 AS build
WORKDIR /app
COPY package.json bun.lock ./
COPY apps ./apps
COPY test ./test
COPY scripts ./scripts
# Default BuildKit network. It does not set net.ipv4.ip_unprivileged_port_start
# and does not request the network.host privilege.
RUN bun install --frozen-lockfile
WORKDIR /app/apps/backend
RUN bunx --bun prisma generate && bun run types
ARG APP=public
ARG PUBLIC_ORIGIN=
ARG MEMBERS_ORIGIN=
ARG BACKEND_ORIGIN=
ENV PUBLIC_ORIGIN=${PUBLIC_ORIGIN}
ENV MEMBERS_ORIGIN=${MEMBERS_ORIGIN}
ENV BACKEND_ORIGIN=${BACKEND_ORIGIN}
WORKDIR /app/apps/${APP}
COPY --from=node /usr/local/bin/node /usr/local/bin/node
ENV GSSC_NODE_BIN=/usr/local/bin/node
RUN bun run build

FROM oven/bun:1.3.14
ARG APP=public
ARG PORT=4200
WORKDIR /srv
COPY docker/serve-static.ts docker/site-origin-page.ts /srv/
COPY --from=build /app/dist/${APP} /srv/site
ENV STATIC_ROOT=/srv/site
ENV PORT=${PORT}
EXPOSE ${PORT}
CMD ["bun", "/srv/serve-static.ts"]
