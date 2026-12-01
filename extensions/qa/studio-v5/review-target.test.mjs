import assert from "node:assert/strict"
import test from "node:test"
import {
  validateReviewTarget,
  reviewMcpScopes,
} from "../../deployment/studio-review-guest-server.ts"

const publicTarget = {
  origin: "https://studio-review-130-110-238-163.nip.io",
  stateDir: "/mnt/development/runtime/studio-review-public-guest-20261201",
  port: 4390,
}
const localTarget = {
  origin: "https://127.0.0.1:4391",
  stateDir: "/mnt/development/runtime/studio-review-v5-qa-20261201",
  port: 4391,
}

test("preserves the exact public review target", () => {
  assert.equal(validateReviewTarget(publicTarget), "public-guest")
})
test("permits one separate loopback QA target", () => {
  assert.equal(validateReviewTarget(localTarget), "loopback-qa")
})
for (const [name, target] of [
  [
    "local origin with retained public state",
    { ...localTarget, stateDir: publicTarget.stateDir },
  ],
  [
    "public origin with disposable QA state",
    { ...publicTarget, stateDir: localTarget.stateDir },
  ],
  ["local origin with another port", { ...localTarget, port: 4392 }],
  ["localhost alias", { ...localTarget, origin: "http://localhost:4391" }],
  ["all-interface URL", { ...localTarget, origin: "http://0.0.0.0:4391" }],
  ["plain HTTP loopback", { ...localTarget, origin: "http://127.0.0.1:4391" }],
  ["production apex", { ...publicTarget, origin: "https://tadazz.com" }],
  [
    "production subdomain",
    { ...publicTarget, origin: "https://www.tadazz.com" },
  ],
  [
    "unregistered public origin",
    { ...publicTarget, origin: "https://example.invalid" },
  ],
  [
    "private review state",
    {
      ...publicTarget,
      stateDir: "/mnt/development/runtime/studio-review-20261130",
    },
  ],
]) {
  test(`rejects ${name}`, () => {
    assert.throws(() => validateReviewTarget(target))
    assert.throws(() => reviewMcpScopes(target))
  })
}

const fullReviewScopes = [
  "tadazz.drafts.read",
  "tadazz.drafts.write",
  "tadazz.catalog.read",
  "tadazz.library.write",
]
for (const [name, target] of [
  ["public guest", publicTarget],
  ["isolated loopback QA", localTarget],
]) {
  test(`${name} explicitly permits four consented Studio MCP scopes`, () => {
    assert.deepEqual(reviewMcpScopes(target), fullReviewScopes)
  })
}
