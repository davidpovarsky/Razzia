# Build tools only; renderer/application/browser work starts after host admission.
# Runtime uses the original read-only, network-none, ordinary-user boundary.
ARG TQL_NODE_IMAGE
FROM ${TQL_NODE_IMAGE}
WORKDIR /cleanup
ENV PLAYWRIGHT_BROWSERS_PATH=/opt/playwright
RUN npm install --global pnpm@11 \
 && apt-get update \
 && apt-get install -y --no-install-recommends python3 openssl ffmpeg=7:5.1.9-0+deb12u1 libfreetype6 \
 && rm -rf /var/lib/apt/lists/*
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY packages/common/package.json ./packages/common/
COPY packages/web/package.json ./packages/web/
COPY packages/socket/package.json ./packages/socket/
COPY packages/e2e/package.json ./packages/e2e/
COPY extensions/package.json ./extensions/
COPY extensions/src/mcp-app/package.json ./extensions/src/mcp-app/
RUN pnpm install --frozen-lockfile --ignore-scripts
COPY . .
RUN node -e 'if (process.versions.node.split(".")[0] !== "26") process.exit(1)' \
 && pnpm --dir extensions exec node -e 'if (require("esbuild").version !== "0.28.2") process.exit(1)' \
 && pnpm --dir extensions exec playwright install --with-deps chromium webkit \
 && mkdir -p /opt/playwright \
 && chmod -R a+rX /opt/playwright \
 && node --version \
 && pnpm --version \
 && pnpm --dir extensions exec playwright --version \
 && python3 -c "import re,subprocess; assert all(re.match(r'^'+tool+r' version 5\.1\.9(?:[-\s]|$)',subprocess.check_output([tool,'-version'],text=True)) for tool in ('ffmpeg','ffprobe'))"
ARG TQL_CANDIDATE_SHA
LABEL org.opencontainers.image.revision=${TQL_CANDIDATE_SHA}
