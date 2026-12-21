import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { DatabaseSync } from "node:sqlite"
import { describe, expect, it } from "vitest"
import { activityIpBytes, createActivityGeoLookup } from "./activity-geoip"

describe("local country lookup", () => {
  it("normalizes IPv4, compressed IPv6 and mapped addresses without retaining them", () => {
    expect(activityIpBytes("8.8.8.8")?.bytes.toString("hex")).toBe("08080808")
    expect(activityIpBytes("::ffff:8.8.8.8")?.family).toBe(4)
    expect(activityIpBytes("2001:4860:4860::8888")?.bytes.toString("hex")).toBe(
      "20014860486000000000000000008888",
    )
    expect(activityIpBytes("garbage")).toBeNull()
  })
  it("uses local indexed ranges and keeps missing/private addresses unknown", () => {
    const dir = mkdtempSync(join(tmpdir(), "activity-country-")),
      path = join(dir, "country.sqlite")
    const db = new DatabaseSync(path)
    db.exec(
      "CREATE TABLE geoip_meta(key TEXT,value TEXT);INSERT INTO geoip_meta VALUES('format','tadazz-country-v1');CREATE TABLE geoip_ranges(family INTEGER,ip_start BLOB,ip_end BLOB,country TEXT,PRIMARY KEY(family,ip_start));",
    )
    const add = (a: string, b: string, country: string) =>
      db
        .prepare("INSERT INTO geoip_ranges VALUES(?,?,?,?)")
        .run(
          activityIpBytes(a)!.family,
          activityIpBytes(a)!.bytes,
          activityIpBytes(b)!.bytes,
          country,
        )
    add("8.8.8.0", "8.8.8.255", "US")
    add("2001:4860::", "2001:4860:ffff:ffff:ffff:ffff:ffff:ffff", "US")
    add("192.168.0.0", "192.168.255.255", "GB")
    db.close()
    const reader = createActivityGeoLookup(path)
    expect(reader.lookup("8.8.8.8")).toBe("US")
    expect(reader.lookup("8.8.9.1")).toBeNull()
    expect(reader.lookup("2001:4860:4860::8888")).toBe("US")
    expect(reader.lookup("192.168.1.1")).toBeNull()
    expect(reader.lookup("127.0.0.1")).toBeNull()
    expect(reader.lookup("2001:db8::1")).toBeNull()
    expect(reader.lookup("fe80::1")).toBeNull()
    reader.close()
    rmSync(dir, { recursive: true, force: true })
  })
})
