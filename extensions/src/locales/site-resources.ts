import de from "../site/locales/de.json" with { type: "json" }
import en from "../site/locales/en.json" with { type: "json" }
import es from "../site/locales/es.json" with { type: "json" }
import fr from "../site/locales/fr.json" with { type: "json" }
import he from "../site/locales/he.json" with { type: "json" }
import it from "../site/locales/it.json" with { type: "json" }
import ja from "../site/locales/ja.json" with { type: "json" }
import tr from "../site/locales/tr.json" with { type: "json" }
import vi from "../site/locales/vi.json" with { type: "json" }
import hebrewRefinements from "../site/locales/refinements.he.json" with { type: "json" }

const dictionaries = { de, en, es, fr, he, it, ja, tr, vi }

/** Native join and editor screens need these labels even when the website is off. */
export const getSiteResources = (): Record<
  string,
  { tadazzSite: Record<string, string> }
> =>
  Object.fromEntries(
    Object.entries(dictionaries).map(([language, dictionary]) => [
      language,
      {
        tadazzSite: {
          ...dictionary,
          ...(language === "he" ? hebrewRefinements : {}),
        },
      },
    ]),
  )
