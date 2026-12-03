FROM oven/bun:1.3.14 AS build
WORKDIR /app
COPY package.json bun.lock ./
COPY apps ./apps
COPY test ./test
COPY scripts ./scripts
# A private network namespace makes the engine set
# net.ipv4.ip_unprivileged_port_start. That write is denied here.
# Host network does not set the sysctl and is not a privileged daemon.
RUN --network=host bun install --frozen-lockfile
WORKDIR /app/apps/backend
RUN --network=host bunx --bun prisma generate && bun run types
ARG APP=public
ARG PUBLIC_ORIGIN=
ARG MEMBERS_ORIGIN=
ARG BACKEND_ORIGIN=
ENV PUBLIC_ORIGIN=${PUBLIC_ORIGIN}
ENV MEMBERS_ORIGIN=${MEMBERS_ORIGIN}
ENV BACKEND_ORIGIN=${BACKEND_ORIGIN}
WORKDIR /app/apps/${APP}
RUN --network=host bun run build

FROM oven/bun:1.3.14
ARG APP=public
ARG PORT=4200
WORKDIR /srv
COPY docker/serve-static.ts /srv/serve-static.ts
COPY --from=build /app/dist/${APP} /srv/site
ENV STATIC_ROOT=/srv/site
ENV PORT=${PORT}
EXPOSE ${PORT}
CMD ["bun", "/srv/serve-static.ts"]
