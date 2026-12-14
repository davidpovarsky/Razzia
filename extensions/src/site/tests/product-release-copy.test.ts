import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"
import { publicDemoCatalogue } from "../../core/show-library/public-demo-catalogue"

// Independent acceptance oracle: owner decision Asana 1221203291260953.
const birthdayCopy =
  "Celebrate someone special with childhood photos, funny memories and a personalised birthday tribute."
const schoolCopy =
  "An interactive classroom quiz covering maths, English and science."

const latestApprovedCopy = [
  {
    id: "perfect-pair",
    description:
      "Celebrate the chosson and kallah with memories, favourites and fun questions.",
  },
  {
    id: "through-the-years",
    description:
      "Celebrate an anniversary with family history, photographs and treasured memories.",
  },
  {
    id: "story",
    description: "Choose characters and adventures to create a story together.",
  },
] as const

describe("owner-approved public catalogue copy", () => {
  it.each(latestApprovedCopy)(
    "$id retains the latest approved description after integration",
    ({ id, description }) => {
      expect(publicDemoCatalogue.find((game) => game.id === id)?.desc).toBe(
        description,
      )
    },
  )
  it("uses the approved celebration copy rather than a television promise", () => {
    expect(
      publicDemoCatalogue.find(({ id }) => id === "birthday-spotlight")?.desc,
    ).toBe(birthdayCopy)
  })
  it("keeps the existing school game id while using its approved name and description", () => {
    expect(
      publicDemoCatalogue.find(({ id }) => id === "classroom"),
    ).toMatchObject({
      title: "School Files",
      desc: schoolCopy,
      themeId: "school-files",
    })
  })
  for (const locale of ["en", "fr", "de", "es", "it", "ja", "tr", "vi", "he"]) {
    it(`${locale} has explicit translations of the approved catalogue copy`, () => {
      const dictionary = JSON.parse(
        readFileSync(
          new URL(`../locales/${locale}.json`, import.meta.url),
          "utf8",
        ),
      ) as Record<string, string>
      for (const key of [
        birthdayCopy,
        schoolCopy,
        "School Files",
        ...latestApprovedCopy.map(({ description }) => description),
      ]) {
        expect(dictionary[key], `${locale}: ${key}`).toBeTruthy()
      }
      expect(dictionary[birthdayCopy]).not.toMatch(
        /television|télévis|TV|טלוויז|テレビ|truyền hình/iu,
      )
    })
  }
})
