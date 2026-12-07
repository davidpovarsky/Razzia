import classicManifest from "./classic.manifest.json" with { type: "json" }
import { showThemeDefinitionSchema, SHOW_THEME_LOCALES } from "./definition"
import { ORIGINAL_SLOT_RENDERERS } from "./original-theme-families"
import { SCHOOL_FILES_THEME_VERSION } from "./approved-theme-versions"
import { SHOW_THEME_SLOTS } from "./selection"

/**
 * Original Memory Files 1.0.0 artwork/composition, restored with the owner's
 * permission as a distinct native revision. Existing school-files@1.0.0 stays
 * unchanged. Public content and all timing, audio and scoring remain Tadazz-owned.
 */
function makeSchoolFilesTheme() {
  const theme = showThemeDefinitionSchema.parse(classicManifest)
  theme.id = "school-files"
  theme.version = SCHOOL_FILES_THEME_VERSION
  theme.kind = "code-backed"
  theme.rendererId = "tadazz-original-stage"
  theme.nameKey = "schoolFiles:name"
  theme.descriptionKey = "schoolFiles:description"
  theme.provenance =
    "Owner-authorized restoration of original Memory Files 1.0.0 React/CSS archive composition (source 206643a754b5fd6c4c13ce5f3e542f8d8783a122). Public School Files/Class Files branding; no private game, event wordmark, or historical soundtrack. Current native Tadazz engine and audio policies retained."
  const names = [
    "School Files",
    "Dossiers de classe",
    "Klassenakten",
    "Archivos de clase",
    "Fascicoli di classe",
    "クラス・ファイル",
    "Sınıf Dosyaları",
    "Hồ sơ lớp học",
    "תיקי הכיתה",
  ]
  const descriptions = [
    "The original purple class archive: cream papers, lilac and coral folders, stamps and playful typography.",
    "Les archives de classe originales : papiers crème, dossiers lilas et corail, tampons et typographie ludique.",
    "Das ursprüngliche Klassenarchiv mit cremefarbenem Papier, lila und korallfarbenen Ordnern und Stempeln.",
    "El archivo de clase original: papeles crema, carpetas lila y coral, sellos y tipografía divertida.",
    "L'archivio di classe originale: fogli crema, cartelle lilla e corallo, timbri e tipografia giocosa.",
    "クリーム色の紙、ライラックとコーラルのフォルダー、スタンプが彩るオリジナルのクラス・アーカイブ。",
    "Krem kâğıtlar, lila ve mercan klasörler, damgalar ve eğlenceli yazılarla özgün sınıf arşivi.",
    "Kho lưu trữ lớp học nguyên bản với giấy kem, bìa tím và san hô, con dấu và chữ vui nhộn.",
    "ארכיון הכיתה המקורי: דפי קרם, תיקיות לילך וקורל, חותמות וטיפוגרפיה משעשעת.",
  ]
  const defaults = [
    "Default",
    "Par défaut",
    "Standard",
    "Predeterminado",
    "Predefinito",
    "標準",
    "Varsayılan",
    "Mặc định",
    "ברירת מחדל",
  ]
  const silent = [
    "Silent",
    "Silencieux",
    "Stumm",
    "Silencio",
    "Silenzioso",
    "無音",
    "Sessiz",
    "Im lặng",
    "ללא קול",
  ]
  theme.localizations = showThemeDefinitionSchema.shape.localizations.parse(
    Object.fromEntries(
      SHOW_THEME_LOCALES.map((locale, index) => [
        locale,
        {
          [theme.nameKey]: names[index],
          [theme.descriptionKey]: descriptions[index],
          "extensions:themes.default": defaults[index],
          "extensions:themes.silent": silent[index],
        },
      ]),
    ),
  )
  theme.tokens = {
    ...theme.tokens,
    background: "#1d1730",
    foreground: "#fff7e9",
    accent: "#c8b3f1",
    effects: "original-theme-v1",
    contrast: "dark-on-light-with-selected-outline",
    palette: {
      night: "#1d1730",
      purple: "#583e81",
      violet: "#7861af",
      pink: "#fb917e",
      blue: "#c8b3f1",
      royal: "#583e81",
      lime: "#8adfc7",
      gold: "#f7c86d",
      cream: "#fff7e9",
      ink: "#241a36",
    },
  }
  theme.capabilities.maxAnswers = 5
  theme.assets.push({
    id: "school-files.archive-backdrop",
    kind: "image",
    url: "/tadazz-show/school-files/archive-backdrop.png",
    rights: "owner-authorized",
    preload: "critical",
    bytes: 5007,
    sha256: "0a8f09d3db4843b73d5410ef7c515011953d041212a70b118f9fdb5aa07334e6",
    provenance:
      "Exact unbranded archive backdrop from owner-authorized Memory Files 1.0.0; original archive SHA256 041e64a214f6121b3492b736956884495147be061988ed9285b3f179b89204b0.",
  })
  theme.assets.push({
    id: "school-files.poster",
    kind: "image",
    url: "/tadazz-show/school-files/poster.png",
    rights: "owner-authorized",
    preload: "slot",
    bytes: 390819,
    sha256: "3c2631627a501fb901de89e0ee4c3fce84b5059cba1e1670d8ed37df3f27508d",
    provenance:
      "Actual native SchoolFilesOpening 1.1 composition captured at 1280x720 with the original Georgia/Trebuchet typography and generic School Files/Class Files wording. Derived from owner-authorized Memory Files 1.0.0 source 206643a754b5fd6c4c13ce5f3e542f8d8783a122. Exact capture independently qualified after descendant-font and original-symbol coverage review; no AI artwork, private event poster or font files imported.",
  })
  theme.posterAssetId = "school-files.poster"
  theme.adapterAssets = {
    questionBackdrop: "school-files.archive-backdrop",
    showBackdrop: "school-files.archive-backdrop",
    brandLogo: "classic-logo",
  }
  SHOW_THEME_SLOTS.forEach((slotId, index) => {
    const slot = theme.slots[slotId]
    slot.defaultVariantId = `school-files.${slotId}.default`
    slot.variants = [
      {
        id: slot.defaultVariantId,
        labelKey: "extensions:themes.default",
        rendererId: ORIGINAL_SLOT_RENDERERS[index],
        backgroundAssetId: "school-files.archive-backdrop",
        logoAssetId: "classic-logo",
        animationId: `school-files.${slotId}`,
      },
    ]
  })
  // No historical package audio is imported. All URLs, volumes, timing, roles,
  // loops and restart policies stay exactly those of current platform defaults.
  for (const event of Object.values(theme.audioEvents)) {
    event.defaultVariantId = event.defaultVariantId.replace(
      /^tadazz-classic\./u,
      "school-files.",
    )
    for (const variant of event.variants) {
      variant.id = variant.id.replace(/^tadazz-classic\./u, "school-files.")
    }
  }
  for (const cue of Object.values(theme.choreographyCues)) {
    cue.variantId = cue.variantId.replace(/^tadazz-classic\./u, "school-files.")
  }

  return showThemeDefinitionSchema.parse(theme)
}

export const schoolFilesTheme = makeSchoolFilesTheme()
