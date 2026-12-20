import { expect, it } from "vitest"
import { ExtensionGameSession } from "./session"

it("publishes a new host revision when voting opens within the same question", () => {
  const session = new ExtensionGameSession("same-phase", null)
  const snapshot = () => session.getStateSnapshot("manager", [])
  session.setPhase("question")
  session.syncHostControlRevision(10)
  const before = snapshot()

  session.setPhase("question")
  session.syncHostControlRevision(11)
  const open = snapshot()
  expect(open.seq).toBe(before.seq + 1)
  expect(open.epoch).toBe(before.epoch)
  expect(open.phase).toBe(before.phase)
  session.syncHostControlRevision(11)
  expect(snapshot().seq).toBe(open.seq)

  session.setPhase("responses")
  const changed = snapshot()
  session.syncHostControlRevision(12)
  expect(snapshot().seq).toBe(changed.seq)
})
