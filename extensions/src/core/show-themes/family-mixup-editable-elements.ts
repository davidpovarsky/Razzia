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

/** The shared native transition screen exposes the same bounded foreground layer. */
export const nativeInterimEditableElements = familyMixupEditableElements.filter(
  (element) => element.id === "theme:interim-art",
)
