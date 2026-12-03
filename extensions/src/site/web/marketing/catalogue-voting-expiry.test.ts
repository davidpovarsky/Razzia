import { describe, expect, it, vi } from "vitest"
import { revealAfterVotingLock } from "./catalogue-voting-expiry"

describe("Family demo voting expiry", () => {
  it("waits for the visible native lock to finish before revealing results", async () => {
    const lock = Promise.withResolvers<undefined>()
    const lockVoting = vi.fn(() => lock.promise)
    const reveal = vi.fn(() => Promise.resolve())
    const expiry = revealAfterVotingLock({
      lockVoting,
      reveal,
      isCurrent: () => true,
    })

    expect(lockVoting).toHaveBeenCalledOnce()
    expect(reveal).not.toHaveBeenCalled()
    lock.resolve(undefined)
    await expiry
    expect(reveal).toHaveBeenCalledOnce()
  })

  it("ignores an expiry that has already lost its question owner", async () => {
    const lockVoting = vi.fn(() => Promise.resolve())
    const reveal = vi.fn(() => Promise.resolve())

    await revealAfterVotingLock({
      lockVoting,
      reveal,
      isCurrent: () => false,
    })

    expect(lockVoting).not.toHaveBeenCalled()
    expect(reveal).not.toHaveBeenCalled()
  })

  it("does not reveal after effect cleanup while the lock is pending", async () => {
    const lock = Promise.withResolvers<undefined>()
    const reveal = vi.fn(() => Promise.resolve())
    let active = true
    const expiry = revealAfterVotingLock({
      lockVoting: () => lock.promise,
      reveal,
      isCurrent: () => active,
    })

    active = false
    lock.resolve(undefined)
    await expiry
    expect(reveal).not.toHaveBeenCalled()
  })

  it("cannot reveal an old question after replay or navigation starts a new epoch", async () => {
    const oldLock = Promise.withResolvers<undefined>()
    const newLock = Promise.withResolvers<undefined>()
    const oldReveal = vi.fn(() => Promise.resolve())
    const newReveal = vi.fn(() => Promise.resolve())
    let epoch = 1
    const oldExpiry = revealAfterVotingLock({
      lockVoting: () => oldLock.promise,
      reveal: oldReveal,
      isCurrent: () => epoch === 1,
    })

    epoch = 2
    const newExpiry = revealAfterVotingLock({
      lockVoting: () => newLock.promise,
      reveal: newReveal,
      isCurrent: () => epoch === 2,
    })

    newLock.resolve(undefined)
    await newExpiry
    oldLock.resolve(undefined)
    await oldExpiry
    expect(newReveal).toHaveBeenCalledOnce()
    expect(oldReveal).not.toHaveBeenCalled()
  })

  it("preserves a lock failure for the player error handler without revealing", async () => {
    const failure = new Error("Voting lock failed")
    const reveal = vi.fn(() => Promise.resolve())

    await expect(
      revealAfterVotingLock({
        lockVoting: () => Promise.reject(failure),
        reveal,
        isCurrent: () => true,
      }),
    ).rejects.toBe(failure)

    expect(reveal).not.toHaveBeenCalled()
  })
})
