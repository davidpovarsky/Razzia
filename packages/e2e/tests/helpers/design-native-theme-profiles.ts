/** Source-only profiles. Native and visual acceptance are recorded by the journey, never here. */
export type NativeThemeLocale = "en" | "he"
export type NativeThemeKey = "time-travellers" | "staff-party"

type ThemeProfile = {
  key: NativeThemeKey
  id: string
  name: string
  preflightName: string
  version: string
  prefix: "tt" | "sp"
  versionAttribute: string
  packageSourceCommit: string
  packageArchiveSha256: string
  implementationCommit: string
  originalSourceSha256: string
  poster: {
    selector: string
    sha256: string
    width: number
    height: number
    bytes: number
  }
  titleSelector: string
  subtitleSelector: string
  correctSelector: string
  favouriteSelector: string
  defaultTitle: Record<NativeThemeLocale, string>
  customTitle: Record<NativeThemeLocale, string>
  customSubtitle: Record<NativeThemeLocale, string>
}

export const nativeThemeProfiles = {
  "time-travellers": {
    key: "time-travellers",
    id: "time-travellers-original",
    name: "Time Travellers",
    preflightName: "Time Travellers",
    version: "1.0.0",
    prefix: "tt",
    versionAttribute: "data-time-travellers-version",
    packageSourceCommit: "0af7c5d7e34836ae10ff5574f2f6ae345c5c783e",
    packageArchiveSha256:
      "8f4d9610165d5a4f4409ea25c06e1cd30c0691376276fdee861326bb717fee10",
    implementationCommit: "cdbf030a3b7be82730e91cabe1f5f29ad6c471cf",
    originalSourceSha256:
      "52f4e223053fd5df9ce193b6e4b5fbbf76213a87267ce20a4ba9d13016763a8f",
    poster: {
      selector: ".tt-original-cover > img",
      sha256:
        "61451f9324e87d9640612c9aa833b52ed21cdae53ed3a754645c84a4ee9609fd",
      width: 1448,
      height: 580,
      bytes: 262718,
    },
    titleSelector: ".tt-original-title",
    subtitleSelector: ".tt-original-caption .tt-subtitle",
    correctSelector: '.tt-verdict[data-verdict="correct"]',
    favouriteSelector: '.tt-verdict[data-verdict="favorite"]',
    defaultTitle: { en: "Time Travellers", he: "נוסעים בזמן" },
    customTitle: {
      en: "Our family and friends travel through time — a celebration of memories, discovery and shared stories",
      he: "המשפחה והחברים נוסעים בזמן — ערב של זיכרונות, גילויים וסיפורים משותפים לאורך השנים",
    },
    customSubtitle: {
      en: "An editable title and a long subtitle remain below the original time machine, with the integrated 3D title and the live year counter visible.",
      he: "כותרת אישית וכותרת משנה ארוכה נשמרות מתחת למכונת הזמן המקורית, כאשר שם המשחק התלת־ממדי ומונה השנה החי נשארים גלויים וקריאים.",
    },
  },
  "staff-party": {
    key: "staff-party",
    id: "staff-party-original",
    name: "Out of Office",
    preflightName: "Staff Party",
    version: "1.0.0",
    prefix: "sp",
    versionAttribute: "data-staff-party-version",
    packageSourceCommit: "b38925326bb55e07eb3fa3828541635e051c1ffd",
    packageArchiveSha256:
      "60595e7053f177e0a4fe268bbc24a8d4cd54110408edc0f8c6bb9422ed7962b3",
    implementationCommit: "b38925326bb55e07eb3fa3828541635e051c1ffd",
    originalSourceSha256:
      "eafeed9ed64ca13686759de22bcfe62ba627bc6089618fa1768dfcfc72927c19",
    poster: {
      selector: 'img[data-staff-original-cover="true"]',
      sha256:
        "aa2c6b6bb8ee9c653b2a3515892552fabd21603b76bd7df442a110dd62d7d409",
      width: 1672,
      height: 941,
      bytes: 400318,
    },
    titleSelector: ".sp-cover-copy h1",
    subtitleSelector: ".sp-cover-sub",
    correctSelector: '.sp-verdict[data-verdict="correct"]',
    favouriteSelector: '.sp-verdict[data-verdict="favourite"]',
    defaultTitle: { en: "Out of Office", he: "מחוץ למשרד" },
    customTitle: {
      en: "Out of Office — celebrating the whole team, our shared stories and another year of working together",
      he: "מחוץ למשרד — חוגגים עם כל הצוות, נזכרים בסיפורים המשותפים ומציינים עוד שנה של עשייה ביחד",
    },
    customSubtitle: {
      en: "A long personal subtitle stays below the approved cover so every colleague can read the invitation and the original integrated title remains clear.",
      he: "כותרת משנה אישית וארוכה נשמרת מתחת לעטיפה המאושרת כדי שכל חברות וחברי הצוות יוכלו לקרוא את ההזמנה ואת שם המשחק המקורי בבירור.",
    },
  },
} satisfies Record<NativeThemeKey, ThemeProfile>

export type NativeThemeProfile = (typeof nativeThemeProfiles)[NativeThemeKey]

export function nativeThemeProfile(value: string): NativeThemeProfile {
  if (value !== "time-travellers" && value !== "staff-party") {
    throw new Error(
      "Select time-travellers or staff-party for the native QA theme",
    )
  }
  return nativeThemeProfiles[value]
}

export const nativeThemeViewports = {
  "phone-portrait": { width: 390, height: 844 },
  "phone-landscape": { width: 844, height: 390 },
  "tablet-portrait": { width: 1024, height: 1366 },
  "tablet-landscape": { width: 1366, height: 1024 },
  desktop: { width: 1440, height: 900 },
  projector: { width: 1920, height: 1080 },
} as const
