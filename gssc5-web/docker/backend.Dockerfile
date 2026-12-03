FROM oven/bun:1.3.14
WORKDIR /app
COPY package.json bun.lock ./
COPY apps ./apps
COPY test ./test
RUN bun install --frozen-lockfile
WORKDIR /app/apps/backend
RUN bunx --bun prisma generate
ENV PORT=3000
EXPOSE 3000
CMD ["bun", "run", "src/index.ts"]
