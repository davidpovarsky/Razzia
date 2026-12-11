import { describe, expect, it } from "vitest"
import {
  offeredThemeCatalogRequest,
  readThemeCatalogRequest,
  themeCatalogEditorHref,
  withoutThemeCatalogRequest,
} from "@razzia/web/features/quizz/components/studio/theme-catalog-request"
import { planGameThemeChange, showThemeRegistry } from "../../../core"

const royal = { id: "royal-quiz", version: "1.1.0" }
const school = { id: "school-files", version: "1.1.0" }

describe("theme catalogue handoff to the existing editor", () => {
  it("round-trips an exact offered pin into new and existing editor routes", () => {
    const url = new URL(
      themeCatalogEditorHref(royal, "draft / עברית"),
      "https://tadazz.example",
    )
    expect(url.pathname).toBe(
      "/manager/quizz/draft%20%2F%20%D7%A2%D7%91%D7%A8%D7%99%D7%AA",
    )
    expect(url.hash).toBe("#themes")
    expect(readThemeCatalogRequest(url.search)).toEqual(royal)
    expect(themeCatalogEditorHref(royal)).toBe(
      "/manager/quizz?themeId=royal-quiz&themeVersion=1.1.0#themes",
    )
  })

  it.each([
    "",
    "?themeId=royal-quiz",
    "?themeVersion=1.1.0",
    "?themeId=royal-quiz&themeVersion=",
    "?themeId=royal-quiz&themeId=school-files&themeVersion=1.1.0",
    "?themeId=royal-quiz&themeVersion=1.1.0&themeVersion=1.0.0",
  ])("ignores incomplete or ambiguous requests: %s", (search) => {
    expect(readThemeCatalogRequest(search)).toBeNull()
  })

  it("admits only the exact version offered to the current account", () => {
    const request = readThemeCatalogRequest(
      "?themeId=royal-quiz&themeVersion=1.1.0&overrides=discard",
    )
    expect(offeredThemeCatalogRequest(request, [school])).toBeUndefined()
    expect(
      offeredThemeCatalogRequest(request, [{ ...royal, version: "1.0.0" }]),
    ).toBeUndefined()
    expect(offeredThemeCatalogRequest(request, [royal])).toEqual({
      ...royal,
      overrides: {},
    })
    expect(offeredThemeCatalogRequest(null, [royal])).toBeUndefined()
  })

  it("consumes only the optional catalogue intent without replacing editor history", () => {
    expect(
      withoutThemeCatalogRequest(
        "https://tadazz.example/manager/quizz/saved?lng=he&themeId=royal-quiz&themeVersion=1.1.0&inspect=1#themes",
      ),
    ).toBe("/manager/quizz/saved?lng=he&inspect=1#themes")
  })

  it("uses the existing planner to retain content, custom cover and exact round/settings history", () => {
    const current = {
      ...school,
      overrides: {
        slots: { question: { mediaUrl: "/media/saved_school.png" } },
      },
    }
    const archived = {
      ...royal,
      overrides: {
        slots: { question: { mediaUrl: "/media/saved_royal.png" } },
      },
    }
    const source = {
      defaults: {
        showTheme: current,
        themeHistory: [archived],
        newQuestionMode: "survey" as const,
      },
      items: [{ themeAssignment: { round: { ...school, overrides: {} } } }],
      posterUrl: "/media/my_uploaded_cover.webp",
      questions: [
        { question: "My own question", answers: ["One", "Two"], time: 35 },
      ],
    }
    const before = structuredClone(source)
    const next = offeredThemeCatalogRequest(royal, [royal])

    if (!next) {
      throw new Error("Fixture must offer the exact selected design")
    }

    const plan = planGameThemeChange({
      ...source,
      next,
      registry: showThemeRegistry,
    })
    expect(plan?.defaults.showTheme).toMatchObject(archived)
    expect(plan?.defaults.themeHistory).toEqual([current])
    expect(plan?.posterUrl).toBe(source.posterUrl)
    expect({ ...source.defaults, ...plan?.defaults }.newQuestionMode).toBe(
      "survey",
    )
    expect(source).toEqual(before)
  })
})
