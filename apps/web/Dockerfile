FROM node:24-alpine AS builder
ENV PNPM_HOME=/pnpm
ENV PATH=$PNPM_HOME:$PATH
RUN corepack enable
WORKDIR /app
COPY package.json pnpm-workspace.yaml pnpm-lock.yaml ./
COPY apps/server/package.json apps/server/package.json
COPY apps/web/package.json apps/web/package.json
COPY packages/shared/package.json packages/shared/package.json
COPY packages/db/package.json packages/db/package.json
RUN --mount=type=cache,id=pnpm,target=/pnpm/store pnpm install --frozen-lockfile --filter @repo/web...
COPY tsconfig.base.json ./
COPY packages/shared ./packages/shared
COPY apps/web ./apps/web
ARG VITE_API_BASE_URL=http://localhost:8080
ARG VITE_GITHUB_AUTH_ENABLED=true
ENV VITE_API_BASE_URL=$VITE_API_BASE_URL
ENV VITE_GITHUB_AUTH_ENABLED=$VITE_GITHUB_AUTH_ENABLED
RUN pnpm --filter @repo/web... build

FROM caddy:2-alpine
ENV XDG_CONFIG_HOME=/config
ENV XDG_DATA_HOME=/data
RUN addgroup -S caddy && adduser -S -D -H -h /data -s /sbin/nologin caddy && mkdir -p /srv /config /data && chown -R caddy:caddy /srv /config /data
COPY --from=builder --chown=caddy:caddy /app/apps/web/dist /srv
COPY --chown=caddy:caddy apps/web/Caddyfile /etc/caddy/Caddyfile
USER caddy
EXPOSE 8080
