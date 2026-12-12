import { describe, expect, it } from "vitest"
import {
  matchesExtraFilters,
  restoreExtraFilters,
} from "../web/marketing/catalogue-filters"
import { publicDemoCatalogue } from "../../core/show-library/public-demo-catalogue"

describe("catalogue optional filters", () => {
  const game = publicDemoCatalogue.find((item) => item.id === "great-guessoff")!
  it("keeps all games when there are no filters", () => {
    expect(
      publicDemoCatalogue.every((item) =>
        matchesExtraFilters(item, restoreExtraFilters({})),
      ),
    ).toBe(true)
  })
  it("checks upper duration bound and actual game metadata", () => {
    expect(
      matchesExtraFilters(game, {
        duration: "short",
        audience: "Families",
        format: "Trivia",
      }),
    ).toBe(true)
    expect(
      matchesExtraFilters(game, { duration: "long", audience: "", format: "" }),
    ).toBe(false)
    expect(
      matchesExtraFilters(game, {
        duration: "",
        audience: "Children",
        format: "",
      }),
    ).toBe(false)
    expect(
      matchesExtraFilters(game, {
        duration: "",
        audience: "",
        format: "Story",
      }),
    ).toBe(false)
  })
  it("rejects unsupported saved options", () => {
    const saved: unknown = JSON.parse(
      '{"duration":"bogus","format":"bogus","audience":"bogus"}',
    )

    expect(restoreExtraFilters(saved)).toEqual({
      duration: "",
      format: "",
      audience: "",
    })
  })
  it("restores empty filters from malformed saved roots", () => {
    for (const serialized of ["null", "false", "42", '"short"', "[]"]) {
      const saved: unknown = JSON.parse(serialized)

      expect(restoreExtraFilters(saved)).toEqual({
        duration: "",
        format: "",
        audience: "",
      })
    }

    expect(restoreExtraFilters(undefined)).toEqual({
      duration: "",
      format: "",
      audience: "",
    })
  })
  it("preserves a valid saved field while discarding non-string fields", () => {
    const saved: unknown = JSON.parse(
      '{"duration":"medium","format":42,"audience":["Families"]}',
    )

    expect(restoreExtraFilters(saved)).toEqual({
      duration: "medium",
      format: "",
      audience: "",
    })
  })
})
