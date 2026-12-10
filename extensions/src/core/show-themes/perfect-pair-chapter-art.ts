import type { OpeningCoverTextArea } from "./opening-cover-schema"
import type { ScopedThemeOverrides } from "./selection"

export const PERFECT_PAIR_CHAPTER_VERSION = "1.2.0" as const

type ChapterLocale =
  "en" | "fr" | "de" | "es" | "it" | "ja" | "tr" | "vi" | "he"

export interface PerfectPairChapterArt {
  key: string
  round: number
  variantId: string
  labelKey: string
  labels: Record<ChapterLocale, string>
  asset: {
    id: string
    url: string
    sha256: string
    bytes: number
    width: number
    height: number
    sourceSha256: string
  }
  title: OpeningCoverTextArea
  subtitle: OpeningCoverTextArea
  eyebrow?: {
    area: OpeningCoverTextArea
    labels: Record<ChapterLocale, string>
  }
}

/** Only full-size original chapter sources are admitted here. Round two/three
 * remain on the existing theme until their original projection assets arrive.
 * The PNGs are recorded title-free generated derivatives, not original pixels.
 */
export const perfectPairChapterArt: readonly PerfectPairChapterArt[] = [
  {
    key: "once-upon-a-time",
    round: 1,
    variantId: "perfect-pair.interlude.once-upon-a-time",
    labelKey: "extensions:perfectPair.chapters.onceUponATime",
    labels: {
      en: "Once Upon a Time",
      fr: "Il était une fois",
      de: "Es war einmal",
      es: "Érase una vez",
      it: "C'era una volta",
      ja: "むかしむかし",
      tr: "Bir Varmış Bir Yokmuş",
      vi: "Ngày xửa ngày xưa",
      he: "היה היה",
    },
    asset: {
      id: "perfect-pair.chapter.once-upon-a-time.background",
      url: "/tadazz-show/celebrations/perfect-pair/1.2.0/chapters/once-upon-a-time-title-free-v1.png",
      sha256:
        "788fc3b0270a266a4a2b4aaad6a82227da245ae3773e4e2b7c0def7c044160cb",
      bytes: 2067224,
      width: 1672,
      height: 941,
      sourceSha256:
        "3a9ecd20336bbb6cdeb9fd1394b28c01c3d518d633304fe0c54fdbc215ab22bb",
    },
    title: {
      x: 18.5,
      y: 11.6,
      width: 63.2,
      height: 15.2,
      fontSize: 148,
      color: "#8b571c",
      font: "celebration-serif",
      fontWeight: "400",
      textAlign: "center",
      lineHeight: 1,
      uppercase: true,
      relief: "soft",
    },
    subtitle: {
      x: 20.3,
      y: 29.2,
      width: 61.3,
      height: 9,
      fontSize: 66,
      color: "#f6e5c0",
      font: "celebration-serif",
      fontWeight: "400",
      textAlign: "center",
      lineHeight: 1.1,
      italic: true,
    },
    eyebrow: {
      area: {
        x: 40,
        y: 2.5,
        width: 20.2,
        height: 5.9,
        fontSize: 43,
        color: "#f6e5c0",
        font: "celebration-serif",
        fontWeight: "400",
        textAlign: "center",
        lineHeight: 1,
        uppercase: true,
        letterSpacing: 0.16,
      },
      labels: {
        en: "Round One",
        fr: "Première manche",
        de: "Runde eins",
        es: "Primera ronda",
        it: "Primo turno",
        ja: "第1ラウンド",
        tr: "Birinci tur",
        vi: "Vòng một",
        he: "סיבוב ראשון",
      },
    },
  },
  {
    key: "looking-ahead",
    round: 4,
    variantId: "perfect-pair.interlude.looking-ahead",
    labelKey: "extensions:perfectPair.chapters.lookingAhead",
    labels: {
      en: "Looking Ahead",
      fr: "Regard vers l'avenir",
      de: "Blick in die Zukunft",
      es: "Mirando al futuro",
      it: "Guardando al futuro",
      ja: "これからの未来",
      tr: "Geleceğe bakış",
      vi: "Hướng tới tương lai",
      he: "מבט קדימה",
    },
    asset: {
      id: "perfect-pair.chapter.looking-ahead.background",
      url: "/tadazz-show/celebrations/perfect-pair/1.2.0/chapters/looking-ahead-title-free-v1.png",
      sha256:
        "531a02653e0939564d4a31e9a90c2ecf85173f53f87f2500b903fe565ed4dfd2",
      bytes: 2353596,
      width: 1672,
      height: 941,
      sourceSha256:
        "4ef9bacca0c0634b9e251a1229b3d4b964e51184bd637de728cbba25c9993f59",
    },
    title: {
      x: 43.6,
      y: 21.1,
      width: 43.9,
      height: 28,
      fontSize: 168,
      color: "#f3cf7e",
      font: "celebration-serif",
      fontWeight: "400",
      textAlign: "center",
      lineHeight: 1,
      uppercase: true,
      relief: "soft",
    },
    subtitle: {
      x: 48.4,
      y: 53.6,
      width: 38.7,
      height: 16.9,
      fontSize: 78,
      color: "#123c2c",
      font: "celebration-serif",
      fontWeight: "400",
      textAlign: "center",
      lineHeight: 1.1,
      italic: true,
    },
  },
]

/** This is an intentional card-local template selection, not a derived default.
 * Existing show/role/card precedence remains unchanged. No authored background
 * URL is installed, and the choice is dormant under any other theme/version.
 */
export function perfectPairChapterScope(
  round: number,
): ScopedThemeOverrides | undefined {
  const chapter = perfectPairChapterArt.find((item) => item.round === round)
  return chapter
    ? {
        themeId: "perfect-pair",
        themeVersion: PERFECT_PAIR_CHAPTER_VERSION,
        overrides: { slots: { interlude: { variantId: chapter.variantId } } },
      }
    : undefined
}
