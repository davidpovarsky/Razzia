# ---- BASE ----
FROM node:26.15.1-alpine3.24@sha256:dd6f241b9c59c6b93629e3b597f4581a834bce342b9834a68cd6cb264abe113f AS base
RUN npm install -g pnpm

# ---- BUILDER ----
FROM base AS builder
WORKDIR /app

COPY pnpm-lock.yaml pnpm-workspace.yaml package.json ./
COPY packages/common/package.json ./packages/common/
COPY packages/web/package.json ./packages/web/
COPY packages/socket/package.json ./packages/socket/
COPY packages/e2e/package.json ./packages/e2e/
COPY extensions/package.json ./extensions/
COPY extensions/src/mcp-app/package.json ./extensions/src/mcp-app/

RUN --mount=type=cache,id=pnpm,target=/pnpm/store pnpm install --frozen-lockfile

COPY . .

RUN pnpm build

# Preserve the dotLottie WASM engine in the slim Alpine runner.
RUN mkdir -p /app/runtime && \
    find /app/node_modules -type f -name dotlottie-player.wasm -print -quit | \
      xargs -r -I {} cp {} /app/runtime/dotlottie-player.wasm && \
    test -s /app/runtime/dotlottie-player.wasm

# ---- RUNNER ----
FROM alpine:3.24.2 AS runner

RUN apk add --no-cache nginx nodejs supervisor
RUN --mount=type=bind,source=docker/nginx-buffer-permissions.sh,target=/tmp/nginx-buffer-permissions.sh \
    sh /tmp/nginx-buffer-permissions.sh && \
    su -s /bin/sh -c 'test -x /var/lib/nginx && test -x /var/lib/nginx/tmp' nginx

COPY docker/nginx.conf /etc/nginx/http.d/default.conf
COPY extensions/deployment/nginx-server.conf /etc/nginx/tadazz/server.conf
COPY extensions/deployment/nginx-security-http.conf /etc/nginx/http.d/00-tadazz-security-headers.conf
COPY docker/supervisord.conf /etc/supervisord.conf

COPY --from=builder /app/packages/web/dist /app/web
COPY --from=builder /app/packages/socket/dist/ /app/socket/
COPY --from=builder /app/runtime/dotlottie-player.wasm /app/runtime/dotlottie-player.wasm

EXPOSE 3000

CMD ["supervisord", "-c", "/etc/supervisord.conf"]
