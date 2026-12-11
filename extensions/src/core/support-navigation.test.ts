import test from "node:test"
import assert from "node:assert/strict"
import {
  SUPPORT_NAVIGATION_TARGETS as targets,
  listSupportNavigation,
  resolveSupportNavigation,
  supportEditorTargetFromHash,
} from "./support-navigation.ts"
const ctx = {
  enabled: true,
  authenticated: true,
  owner: false,
  gameId: "saved_game",
  bridgeTargets: new Set(
    targets.filter((t) => t.mode === "bridge").map((t) => t.id),
  ),
}
test("each declared target is unique and internal", () => {
  assert.equal(targets.length, new Set(targets.map((t) => t.id)).size)
  assert.ok(
    targets.every((t) => t.href.startsWith("/") && !t.href.startsWith("//")),
  )
})
test("default and per-bridge release registration fail closed", () => {
  assert.deepEqual(listSupportNavigation({ ...ctx, enabled: false }, "he"), [])
  assert.equal(
    resolveSupportNavigation(
      "editor.timer",
      { ...ctx, bridgeTargets: new Set() },
      "he",
    ),
    null,
  )
})
test("scope and game identity are derived from trusted context", () => {
  assert.equal(
    resolveSupportNavigation(
      "editor.timer",
      { ...ctx, gameId: undefined },
      "he",
    ),
    null,
  )
  assert.equal(resolveSupportNavigation("studio.activity", ctx, "en"), null)
  assert.equal(
    resolveSupportNavigation(
      "editor.timer",
      { ...ctx, gameId: "../unsafe" },
      "en",
    ),
    null,
  )
  assert.equal(
    resolveSupportNavigation("editor.timer", ctx, "he")?.href,
    "/manager/quizz/saved_game#tdz=editor.timer",
  )
})
test("all registered targets resolve and external URL stays first-party", () => {
  const c = { ...ctx, owner: true }
  for (const t of targets) {
    const r = resolveSupportNavigation(t.id, c, "he")
    assert.ok(r, t.id)
    assert.equal(new URL(r.url).origin, "https://tadazz.com")
    assert.equal(r.title, t.title.he)
  }
})
test("only compiled editor bridge targets can be parsed", () => {
  for (const t of targets.filter((t) => t.mode === "bridge"))
    assert.equal(supportEditorTargetFromHash("#tdz=" + t.id), t.id)
  assert.equal(supportEditorTargetFromHash("#tdz=unknown"), null)
  assert.equal(supportEditorTargetFromHash("#tdz=public.pricing"), null)
  assert.equal(supportEditorTargetFromHash("#themes"), null)
})

test("repeat navigation supports a bounded visit identity", () => {
  assert.equal(
    supportEditorTargetFromHash(
      "#tdz=editor.timer&visit=12345678-1234-1234-1234-123456789abc",
    ),
    "editor.timer",
  )
  assert.equal(
    supportEditorTargetFromHash("#tdz=editor.timer&visit=arbitrary"),
    null,
  )
})
