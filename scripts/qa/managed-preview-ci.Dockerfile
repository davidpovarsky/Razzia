# This fixture image is built from the exact CI checkout and addressed by its ID.
# No production image, provider credentials or customer input enters the build.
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
 && pnpm --dir extensions preview:build \
 && TADAZZ_SITE_ENABLED=true VITE_TADAZZ_INLINE_GAME_PREVIEW=true pnpm --filter @razzia/web exec vite build --config ../../extensions/site.vite.config.ts --configLoader runner \
 && mkdir -p /runtime \
 && pnpm --dir extensions exec node -e 'if (require("esbuild").version !== "0.28.2") process.exit(1)' \
 && pnpm --dir extensions exec esbuild qa/package-runtime-server.ts --bundle --platform=node --format=esm --target=node26 --banner:js='import { createRequire as __tadazzCreateRequire } from "node:module"; const require = __tadazzCreateRequire(import.meta.url);' --outfile=/runtime/runtime.mjs \
 && node --check /runtime/runtime.mjs \
 && test -s /runtime/runtime.mjs \
 && pnpm --filter @razzia/e2e exec playwright install --with-deps chromium webkit \
 && chmod -R a+rX /opt/playwright \
 && test -s packages/web/dist/tadazz-application-runtime/renderer.mjs \
 && python3 -c "import re,subprocess; assert all(re.match(r'^'+tool+r' version 5\.1\.9(?:[-\s]|$)',subprocess.check_output([tool,'-version'],text=True)) for tool in ('ffmpeg','ffprobe'))" \
 && ffmpeg -version > /cleanup/ci-ffmpeg-version.txt \
 && ffprobe -version > /cleanup/ci-ffprobe-version.txt \
 && pnpm --version > /cleanup/ci-pnpm-version.txt \
 && node --version > /cleanup/ci-node-version.txt
ARG TQL_CANDIDATE_SHA
LABEL org.opencontainers.image.revision=${TQL_CANDIDATE_SHA}
