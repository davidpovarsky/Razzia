import assert from "node:assert/strict"
import { resolve } from "node:path"

/** The original positional counts mean TOTAL clients across two rooms. */
export function parseSocketLoadOptions(argv, defaultOutput) {
  if (!argv.some((value) => value.startsWith("--"))) {
    assert(argv.length <= 2, "Expected legacy total count and output directory")
    const count = Number(argv[0] ?? 20)
    assert(
      [20, 250].includes(count),
      "Only the reviewed legacy 20/250 total-client probes are supported",
    )

    return {
      schemaVersion: 1,
      mode: "legacy-total",
      count,
      roomCount: 2,
      seatsPerRoom: count / 2,
      output: resolve(argv[1] ?? defaultOutput),
    }
  }

  const values = new Map()
  const names = new Set(["--rooms", "--seats-per-room", "--output-dir"])
  assert(
    argv.length === 6,
    "Explicit matrix requires rooms, seats per room and output",
  )
  for (let index = 0; index < argv.length; index += 2) {
    const name = argv[index],
      value = argv[index + 1]
    assert(names.has(name), `Unknown matrix option: ${name}`)
    assert(!values.has(name), `Duplicate matrix option: ${name}`)
    assert(value && !value.startsWith("--"), `Missing matrix value: ${name}`)
    values.set(name, value)
  }

  assert(
    /^(1|2|5)$/u.test(values.get("--rooms")),
    "Reviewed room counts are 1/2/5",
  )
  assert(
    /^(20|50|100|250)$/u.test(values.get("--seats-per-room")),
    "Reviewed per-room participant counts are 20/50/100/250",
  )
  const roomCount = Number(values.get("--rooms")),
    seatsPerRoom = Number(values.get("--seats-per-room")),
    count = roomCount * seatsPerRoom
  assert(count <= 1250, "The bounded local matrix cannot exceed 1250 clients")

  return {
    schemaVersion: 2,
    mode: "explicit-per-room",
    count,
    roomCount,
    seatsPerRoom,
    output: resolve(values.get("--output-dir")),
  }
}
