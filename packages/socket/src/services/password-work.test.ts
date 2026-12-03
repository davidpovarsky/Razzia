import { describe, expect, it } from "vitest"
import { AsyncLocalStorage } from "node:async_hooks"
import { PasswordWorkAdmission, PasswordWorkBusyError } from "./password-work"

const deferred = <T>() => Promise.withResolvers<T>()

describe("bounded owner password work", () => {
  it("bounds active work and queued retention without overtaking earlier requests", async () => {
    const gate = new PasswordWorkAdmission(2, 2)
    const holds = Array.from({ length: 5 }, () => deferred<number>())
    const started: number[] = []
    const jobs = holds.slice(0, 4).map((hold, index) =>
      gate.run(() => {
        started.push(index)

        return hold.promise
      }),
    )
    expect(started).toEqual([0, 1])
    await expect(gate.run(() => Promise.resolve(99))).rejects.toBeInstanceOf(
      PasswordWorkBusyError,
    )

    holds[0].resolve(0)
    await jobs[0]
    expect(started).toEqual([0, 1, 2])
    const last = gate.run(() => {
      started.push(4)

      return holds[4].promise
    })
    holds[1].resolve(1)
    await jobs[1]
    expect(started).toEqual([0, 1, 2, 3])
    holds[2].resolve(2)
    await jobs[2]
    expect(started).toEqual([0, 1, 2, 3, 4])
    holds[3].resolve(3)
    holds[4].resolve(4)
    expect(await Promise.all([...jobs, last])).toEqual([0, 1, 2, 3, 4])
  })

  it("releases admission after asynchronous failure and synchronous throws", async () => {
    const gate = new PasswordWorkAdmission(1, 1)
    const first = deferred<number>()
    const failed = gate.run(() => first.promise)
    const observed = expect(failed).rejects.toThrow("hash failed")
    const next = gate.run(() => Promise.resolve(7))
    first.reject(new Error("hash failed"))
    await observed
    expect(await next).toBe(7)
    await expect(
      gate.run(() => {
        throw new Error("synchronous hash failure")
      }),
    ).rejects.toThrow("synchronous hash failure")
    expect(await gate.run(() => Promise.resolve(8))).toBe(8)
  })

  it("keeps each queued request's asynchronous account context", async () => {
    const scope = new AsyncLocalStorage<string>()
    const gate = new PasswordWorkAdmission(1, 1)
    const held = Promise.withResolvers<undefined>()
    const first = scope.run("owner-one", () =>
      gate.run(async () => {
        await held.promise

        return scope.getStore()
      }),
    )
    const second = scope.run("owner-two", () =>
      gate.run(() => Promise.resolve(scope.getStore())),
    )
    held.resolve(undefined)
    expect(await Promise.all([first, second])).toEqual([
      "owner-one",
      "owner-two",
    ])
  })

  it("permits a zero-wait queue and rejects invalid capacities", async () => {
    const gate = new PasswordWorkAdmission(1, 0)
    const first = deferred<undefined>()
    const held = gate.run(() => first.promise)
    await expect(gate.run(() => Promise.resolve())).rejects.toBeInstanceOf(
      PasswordWorkBusyError,
    )
    first.resolve(undefined)
    await held
    expect(() => new PasswordWorkAdmission(0, 1)).toThrow()
    expect(() => new PasswordWorkAdmission(1, -1)).toThrow()
    expect(() => new PasswordWorkAdmission(Infinity, 1)).toThrow()
  })
})
