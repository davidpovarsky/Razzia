import { expect, it } from "vitest"
import { usesAtelierLaunch } from "./platform-opening"

it("uses the commissioned launch only for installed Atelier stages", () => {
  expect(usesAtelierLaunch("yhs-atelier", true, true)).toBe(true)
  expect(usesAtelierLaunch("yhs-atelier", false, true)).toBe(false)
  expect(usesAtelierLaunch("yhs-atelier", true, false)).toBe(false)
  expect(usesAtelierLaunch("tadazz-classic", true, true)).toBe(false)
})
