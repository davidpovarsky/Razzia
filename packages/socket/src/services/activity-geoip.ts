import { existsSync, lstatSync, statSync } from "node:fs"
import { isIP } from "node:net"
import { DatabaseSync } from "node:sqlite"

/** Country-only local lookup. No request or IP is ever sent to a provider. */
export function activityIpBytes(input: string): {
  family: number
  bytes: Buffer
} | null {
  let address = input.toLowerCase()

  if (address.startsWith("::ffff:") && isIP(address.slice(7)) === 4) {
    address = address.slice(7)
  }

  const family = isIP(address)

  if (!family) {
    return null
  }

  if (family === 4) {
    return { family, bytes: Buffer.from(address.split(".").map(Number)) }
  }

  if (address.includes(".")) {
    const last = address.lastIndexOf(":")
    const octets = address
      .slice(last + 1)
      .split(".")
      .map(Number)
    address = `${address.slice(0, last + 1) + ((octets[0] << 8) | octets[1]).toString(16)}:${((octets[2] << 8) | octets[3]).toString(16)}`
  }

  const parts = address.split("::")
  const [prefix] = parts
  const suffix = parts.at(1)
  const left = prefix ? prefix.split(":") : []
  const right = suffix ? suffix.split(":") : []
  const words =
    suffix !== undefined
      ? [
          ...left,
          ...Array<string>(8 - left.length - right.length).fill("0"),
          ...right,
        ]
      : left

  if (words.length !== 8) {
    return null
  }

  const bytes = Buffer.alloc(16)
  words.forEach((value, index) => {
    bytes.writeUInt16BE(parseInt(value, 16), index * 2)
  })

  return { family, bytes }
}

function publicAddress(family: number, bytes: Buffer): boolean {
  if (family === 4) {
    const [a, b, c] = bytes

    return !(
      a === 0 ||
      a === 10 ||
      a === 127 ||
      a >= 224 ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 100 && b >= 64 && b <= 127) ||
      (a === 192 && b === 0) ||
      (a === 198 && (b === 18 || b === 19)) ||
      (a === 198 && b === 51 && c === 100) ||
      (a === 203 && b === 0 && c === 113)
    )
  }

  // Global unicast only, excluding the documentation prefix.
  return (
    (bytes[0] & 0xe0) === 0x20 &&
    !(
      bytes[0] === 0x20 &&
      bytes[1] === 1 &&
      bytes[2] === 0x0d &&
      bytes[3] === 0xb8
    )
  )
}

export function createActivityGeoLookup(path: string) {
  const info = lstatSync(path)

  if (!info.isFile() || info.isSymbolicLink() || info.size > 150000000) {
    throw new Error("Invalid local country database")
  }

  const db = new DatabaseSync(path, { readOnly: true })

  try {
    const format = db
      .prepare("SELECT value FROM geoip_meta WHERE key='format'")
      .get()?.value

    if (format !== "tadazz-country-v1") {
      throw new Error("Invalid local country schema")
    }

    const statement = db.prepare(
      "SELECT ip_end,country FROM geoip_ranges WHERE family=? AND ip_start<=? ORDER BY ip_start DESC LIMIT 1",
    )

    return {
      lookup(address: string): string | null {
        const parsed = activityIpBytes(address)

        if (!parsed || !publicAddress(parsed.family, parsed.bytes)) {
          return null
        }

        const row = statement.get(parsed.family, parsed.bytes)

        if (
          !row ||
          !(row.ip_end instanceof Uint8Array) ||
          Buffer.compare(parsed.bytes, row.ip_end) > 0
        ) {
          return null
        }

        return typeof row.country === "string" &&
          /^[A-Z]{2}$/u.test(row.country) &&
          row.country !== "ZZ"
          ? row.country
          : null
      },
      close() {
        db.close()
      },
    }
  } catch (error) {
    db.close()
    throw error
  }
}

let cached: ReturnType<typeof createActivityGeoLookup> | undefined = undefined
let currentPath: string | undefined = undefined
let checkedAt = 0
let currentMtime = 0

export function localActivityCountry(address: string): string | null {
  try {
    const path = process.env.TADAZZ_ACTIVITY_GEOIP_DATABASE

    if (!path) {
      return null
    }

    if (path !== currentPath || Date.now() - checkedAt > 60000) {
      checkedAt = Date.now()
      const mtime = existsSync(path) ? statSync(path).mtimeMs : 0

      if (path !== currentPath || mtime !== currentMtime) {
        cached?.close()
        cached = undefined
        currentPath = path
        currentMtime = mtime

        if (mtime) {
          cached = createActivityGeoLookup(path)
        }
      }
    }

    return cached?.lookup(address) ?? null
  } catch {
    return null
  }
}
