import { createElement } from "react"
import { renderToString } from "react-dom/server"
import { describe, expect, it } from "vitest"
import {
  familyInterimArt,
  familyRoundHeading,
  FamilyMixupEvent,
} from "./FamilyMixupScene"

describe("Authored Family round transitions", () => {
  it.each([
    {
      title: "סיבוב 1 | הכוכבים של המשפחה",
      label: "סיבוב 1",
      heading: "הכוכבים של המשפחה",
      art: "stars",
    },
    {
      title: "סיבוב 2 | חוזרים לשורשים",
      label: "סיבוב 2",
      heading: "חוזרים לשורשים",
      art: "freunds",
    },
    {
      title: "Round 1 | Family Stars",
      label: "Round 1",
      heading: "Family Stars",
      art: "stars",
    },
    {
      title: "Round 2 | Back to our roots",
      label: "Round 2",
      heading: "Back to our roots",
      art: "freunds",
    },
  ])(
    "separates round hierarchy and foreground art for $title",
    ({ title, label, heading, art }) => {
      expect(familyRoundHeading(title)).toEqual({ label, title: heading })
      expect(familyInterimArt(title)).toBe(art)
      const html = renderToString(
        createElement(FamilyMixupEvent, {
          scene: {
            kind: "transition",
            title,
            description: "Authored subtitle",
          },
        }),
      )
      expect(html).toContain("fm-round-interim")
      expect(html).toContain('class="fm-round-heading"')
      expect(html).toContain(label)
      expect(html).toContain(heading)
      expect(html).toContain("Authored subtitle")
      expect(html).toContain(`data-family-art="${art}"`)

      if (art === "stars") {
        expect(html).toContain("fm-stars-illustration")
      } else {
        expect(html).toContain("/interims/refined/freunds-up-close.webp")
      }
    },
  )
})
