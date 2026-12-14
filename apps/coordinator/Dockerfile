FROM node:22-alpine AS build
ENV PNPM_HOME="/pnpm"
ENV PATH="$PNPM_HOME:$PATH"
RUN corepack enable
RUN apk add --no-cache bash jq

WORKDIR /src

COPY . .
RUN --mount=type=cache,id=pnpm,target=/pnpm/store CI=true pnpm install --frozen-lockfile

# The coordinator resolves problem ids from a generated cache.
RUN PROJECT_ROOT=/src pnpm --filter @easyshell/problems run cache:coordinator

WORKDIR /src/apps/coordinator

RUN pnpm exec esbuild src/index.ts --bundle --platform=node --outfile=coordinator.cjs --external:pino --external:pino-pretty --external:thread-stream --external:better-sqlite3

# pino + thread-stream spawn worker threads and resolve files via __dirname, which
# breaks when bundled by esbuild (worker entry resolves to /app/lib/worker.js, missing).
# pino-pretty is the pretty transport @easyshell/logger uses when NODE_ENV != production.
# Deploy a standalone production tree from pnpm-lock.yaml so all direct and
# transitive versions are locked and all node_modules symlinks stay self-contained
# inside /deps.
WORKDIR /src
RUN --mount=type=cache,id=pnpm,target=/pnpm/store \
    CI=true pnpm --filter @easyshell/coordinator --prod --legacy deploy --frozen-lockfile /deps

FROM node:22-alpine AS runtime
WORKDIR /app

COPY --from=build /deps/node_modules ./node_modules
COPY --from=build /src/apps/coordinator/coordinator.cjs coordinator.cjs

EXPOSE 4100
ENTRYPOINT ["node", "coordinator.cjs"]
