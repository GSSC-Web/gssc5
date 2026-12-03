FROM oven/bun:1.3.14
WORKDIR /app
COPY package.json bun.lock ./
COPY apps ./apps
COPY test ./test
# A private network namespace makes the engine set
# net.ipv4.ip_unprivileged_port_start. That write is denied here.
# Host network does not set the sysctl and is not a privileged daemon.
RUN --network=host bun install --frozen-lockfile
WORKDIR /app/apps/backend
RUN --network=host bunx --bun prisma generate
ENV PORT=3000
EXPOSE 3000
CMD ["bun", "run", "src/index.ts"]
