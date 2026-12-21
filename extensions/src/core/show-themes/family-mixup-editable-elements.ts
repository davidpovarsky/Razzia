import { THEME_ELEMENT_EFFECTS, themeEditableElementsSchema } from "./selection"

/** Additive renderer capability metadata, intentionally outside historical immutable theme manifests. */
export const familyMixupEditableElements = themeEditableElementsSchema.parse(
  [
    {
      id: "theme:family-emblem",
      label: { en: "Family illustration", he: "איור משפחתי" },
    },
    {
      id: "theme:interim-art",
      label: { en: "Interim illustration", he: "איור מסך ביניים" },
    },
    {
      id: "theme:interim-layer",
      label: {
        en: "Layered interim illustration",
        he: "איור מעוצב למסך ביניים",
      },
    },
    { id: "theme:trophy", label: { en: "Trophy", he: "גביע" } },
  ].map((item) => ({
    ...item,
    properties: [
      "imageUrl",
      "effect",
      "effectDurationMs",
      "hidden",
      "rotation",
      "width",
      "opacity",
      "offsetX",
      "offsetY",
    ],
    effects: [...THEME_ELEMENT_EFFECTS],
  })),
)

/** Native interims support bounded art and an explicitly authored full-frame layer. */
export const nativeInterimEditableElements = familyMixupEditableElements.filter(
  (element) =>
    element.id === "theme:interim-art" || element.id === "theme:interim-layer",
)
