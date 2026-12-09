FROM oven/bun:1-alpine AS builder
WORKDIR /app

COPY package.json bun.lock ./
RUN bun install --frozen-lockfile

COPY tsconfig.json ./
COPY src ./src
RUN bun build src/server.ts --outdir dist --target bun --minify

FROM oven/bun:1-alpine AS runner
WORKDIR /app

COPY --from=builder --chown=bun:bun /app/dist/server.js ./server.js

USER bun
EXPOSE 4090

CMD ["bun", "run", "server.js"]
