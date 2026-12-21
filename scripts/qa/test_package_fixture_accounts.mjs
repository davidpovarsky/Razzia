import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import test from "node:test"
import { packageFixtureEmail } from "./package-fixture-accounts.ts"

test("the original trio remains distinct from both project fixtures", () => {
  const roles = ["author", "reviewer", "stranger"]
  const groups = [undefined, "chromium", "webkit"].map((project) =>
    roles.map((role) => packageFixtureEmail(project, role)),
  )
  assert.deepEqual(groups[0], [
    "package-author@example.invalid",
    "package-reviewer@example.invalid",
    "package-stranger@example.invalid",
  ])
  assert.equal(new Set(groups.flat()).size, 9)
  for (const project of ["chromium", "webkit"]) {
    for (const role of roles) {
      assert.equal(
        packageFixtureEmail(project, role),
        `package-${project}-${role}@example.invalid`,
      )
    }
  }
})

test("the original recorded login load fits each unchanged account budget", () => {
  const evidence = JSON.parse(
    readFileSync(
      new URL(
        "../../docs/quality-lab/evidence/operator-runtime-contract/original-login-events.json",
        import.meta.url,
      ),
      "utf8",
    ),
  )
  const authorEvents = evidence.events.filter(
    (event) => event.role === "author",
  )
  assert.equal(evidence.authorBudget.admitted, 12)
  assert.equal(evidence.authorBudget.intervalMs, 15 * 60 * 1000)
  assert.equal(authorEvents.length, 14)
  assert.deepEqual(
    authorEvents.map((event) => event.status),
    [...Array(12).fill(200), 401, 401],
  )
  const counts = new Map()
  for (const event of evidence.events) {
    const account = packageFixtureEmail(event.project, event.role)
    counts.set(account, (counts.get(account) ?? 0) + 1)
  }
  for (const project of ["chromium", "webkit"]) {
    assert.equal(counts.get(packageFixtureEmail(project, "author")), 7)
  }
  assert.ok(
    [...counts.values()].every(
      (count) => count < evidence.authorBudget.admitted,
    ),
  )
})

test("unsupported browser projects cannot acquire a fixture identity", () => {
  for (const project of [
    "firefox",
    "",
    "production",
    "chromium/../../private",
  ]) {
    assert.throws(() => packageFixtureEmail(project, "author"))
  }
})
