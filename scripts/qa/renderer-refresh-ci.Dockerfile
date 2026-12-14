# Refresh-only tool image. Application generation starts after host admission.
# No browser is installed or invoked. The unchanged refresh worker owns runtime.
ARG TQL_NODE_IMAGE
FROM ${TQL_NODE_IMAGE}
WORKDIR /cleanup
RUN node -e 'const fs=require("node:fs"),c=require("node:crypto");if(process.version!=="v26.15.0"||process.platform!=="linux"||process.arch!=="x64")process.exit(1);const b=fs.readFileSync(process.execPath);if(b.length!==152966624||c.createHash("sha256").update(b).digest("hex")!=="8d6c23efd53826dd23137d83c44b504c0909357067947bfc3245513ad42027c6")process.exit(1)' \
 && npm install --global pnpm@11.29.1 --ignore-scripts --no-audit --no-fund \
 && test "$(pnpm --version)" = "11.29.1"
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY packages/common/package.json ./packages/common/
COPY packages/web/package.json ./packages/web/
COPY packages/socket/package.json ./packages/socket/
COPY packages/e2e/package.json ./packages/e2e/
COPY extensions/package.json ./extensions/
COPY extensions/src/mcp-app/package.json ./extensions/src/mcp-app/
RUN pnpm install --frozen-lockfile --ignore-scripts
COPY . .
RUN test "$(node --version)" = "v26.15.0" \
 && test "$(pnpm --version)" = "11.29.1" \
 && pnpm --dir extensions exec node -e 'if(require("esbuild").version!=="0.28.2")process.exit(1)' \
 && node -e 'const fs=require("node:fs"),c=require("node:crypto");for(const p of [process.execPath,fs.realpathSync("/usr/local/bin/pnpm")]){const b=fs.readFileSync(p);console.log(JSON.stringify({schema:"renderer-refresh-tool-file-v1",path:p,bytes:b.length,sha256:c.createHash("sha256").update(b).digest("hex")}))}console.log(JSON.stringify({schema:"renderer-refresh-tool-versions-v1",node:process.version,pnpm:"11.29.1",platform:process.platform,arch:process.arch}))'
ARG TQL_CANDIDATE_SHA
LABEL org.opencontainers.image.revision=${TQL_CANDIDATE_SHA}
