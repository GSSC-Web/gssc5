FROM oven/bun:1.3.14
WORKDIR /app
COPY package.json bun.lock ./
COPY apps ./apps
COPY test ./test
# Default BuildKit network. It does not set net.ipv4.ip_unprivileged_port_start
# and does not request the network.host privilege.
RUN bun install --frozen-lockfile
WORKDIR /app/apps/backend
RUN bunx --bun prisma generate
ENV PORT=3000
EXPOSE 3000
CMD ["bun", "run", "src/index.ts"]
