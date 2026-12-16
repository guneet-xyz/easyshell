FROM node:22-alpine AS build
ENV PNPM_HOME="/pnpm"
ENV PATH="$PNPM_HOME:$PATH"
RUN corepack enable
RUN apk add --no-cache bash jq python3 make g++

WORKDIR /src

COPY . .
RUN --mount=type=cache,id=pnpm,target=/pnpm/store CI=true pnpm install --frozen-lockfile

WORKDIR /src/apps/runner

RUN pnpm exec esbuild src/index.ts --bundle --platform=node --outfile=runner.cjs \
    --external:better-sqlite3 \
    --external:pino \
    --external:pino-pretty \
    --external:thread-stream

# esbuild externalizes better-sqlite3 (native addon), pino, pino-pretty and
# thread-stream (worker-thread + dynamic require quirks). Deploy a standalone
# production tree from pnpm-lock.yaml so all direct and transitive versions
# are locked and all node_modules symlinks stay self-contained inside /deps.
WORKDIR /src
RUN --mount=type=cache,id=pnpm,target=/pnpm/store \
    CI=true pnpm --filter @easyshell/runner --prod --legacy deploy --frozen-lockfile /deps

FROM node:22-alpine AS runtime
RUN apk add --no-cache docker-cli busybox-static
WORKDIR /app

COPY --from=build /deps/node_modules ./node_modules
COPY --from=build /src/apps/runner/runner.cjs runner.cjs

EXPOSE 4200
ENTRYPOINT ["node", "runner.cjs"]
