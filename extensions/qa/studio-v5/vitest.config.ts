import { defineConfig } from "vitest/config"
import { fileURLToPath } from "node:url"
const at = (p: string) => fileURLToPath(new URL(p, import.meta.url))

export default defineConfig({
  resolve: {
    alias: {
      "@razzia/common": at("../../../packages/common/src"),
      "@razzia/socket": at("../../../packages/socket/src"),
      "@razzia/extensions": at("../../src"),
      "@razzia/web": at("../../../packages/web/src"),
    },
  },
  test: {
    include: ["extensions/qa/studio-v5/sequence.test.ts"],
    setupFiles: ["packages/socket/src/test/setup.ts"],
    testTimeout: 30000,
    env: {
      MANAGER_PASSWORD: "isolated-studio-v5-test-password",
      JWT_SECRET: "isolated-studio-v5-test-secret-at-least-32-characters",
    },
  },
})
