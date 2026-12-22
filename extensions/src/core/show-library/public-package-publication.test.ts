import { describe, expect, it } from "vitest"
import { publicPackagePublicationSchema } from "./public-package-publication"

// Public release metadata only. The immutable publication digest is the trust pin.
const releasedOffice = {
  "assetsDigest": "63f2c1145a171b569fe846cf773fdee95be72d56942a60793598fa3cce636a2d",
  "buildDigest": "38cae91f9bccb6a9eec919c8ae633bce432f0f1f4997d0ee03b02f71db81f891",
  "catalogueId": "office-plot-twist",
  "catalogueShowDigest": "d4fcd38857cf0a336103e2b2db0c31b0246dee982a72136c41cd5dff076982e7",
  "definitionsDigest": "87f8cbeacf7eb1170d29bdc1278b408fed51883e42ea94bb6900daa31694dbfe",
  "formatVersion": 1,
  "packageId": "office-plot-twist-original",
  "packageVersion": "1.0.0",
  "qaEvidenceSha256": "b658cc79a5c32ece4f7ec0b6887e5f8f13406b4e7a60e454b2137848dd9c7093",
  "runtimeOrigin": "https://www.tadazz.com",
  "showDigest": "d4fcd38857cf0a336103e2b2db0c31b0246dee982a72136c41cd5dff076982e7",
  "sourceDigest": "e1edc382fc6cb3ef82b7faa359838b3062ab492c073dcadcb4902c1a2794bf6c",
  "themeId": "office-plot-twist-atelier",
  "themeVersion": "1.0.0"
}

describe("released Office publication compatibility", () => {
  it("accepts the exact previously released publication", () => {
    expect(publicPackagePublicationSchema.safeParse(releasedOffice).success).toBe(true)
  })

  it("rejects changes to the legacy publication and arbitrary legacy versions", () => {
    for (const altered of [
      { ...releasedOffice, sourceDigest: "0".repeat(64) },
      { ...releasedOffice, runtimeOrigin: "https://example.test" },
      { ...releasedOffice, themeVersion: "1.0.2" },
      { ...releasedOffice, catalogueId: "staff-party" },
    ]) {
      expect(publicPackagePublicationSchema.safeParse(altered).success).toBe(false)
    }
  })

  it("accepts the current Office version for new publications", () => {
    expect(publicPackagePublicationSchema.safeParse({
      ...releasedOffice,
      packageVersion: "1.0.2",
      themeVersion: "1.0.2",
    }).success).toBe(true)
  })
})
