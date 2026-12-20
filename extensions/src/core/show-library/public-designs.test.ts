import { expect, it } from "vitest"
import { publicDemoCatalogue, getPublicDemo } from "./public-demo-catalogue"
import {
  publicDesignIds,
  isPublicDesign,
  canOfferInstalledDesign,
} from "./public-designs"

it("limits shared designs to published ready-made games", () => {
  expect([...publicDesignIds].sort()).toEqual(
    publicDemoCatalogue.map((game) => game.themeId).sort(),
  )
  expect(isPublicDesign({ id: "office-plot-twist-atelier" })).toBe(true)
  expect(isPublicDesign({ id: "yhs-atelier" })).toBe(false)
  expect(canOfferInstalledDesign({ id: "yhs-atelier" })).toBe(false)
  expect(getPublicDemo("yhs-atelier")).toBeFalsy()
})
