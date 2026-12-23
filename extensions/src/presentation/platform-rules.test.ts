import { readdirSync, readFileSync } from "node:fs"
import i18next from "i18next"
import { createElement, type ReactElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { I18nextProvider } from "react-i18next"
import { describe, expect, it } from "vitest"
import {
  getPublicDemo,
  publicDemoCatalogue,
  staffEditableShow,
} from "../core/show-library/public-demo-catalogue"
import { compileFullShowPreviewTimeline } from "../core/show-library/full-show-preview-timeline"
import { showThemeRegistry } from "../core/show-themes/registry"
import { resolveShowTheme } from "../core/show-themes/resolve"
import { PlatformClosingBoundary } from "./platform-closing"
import { PlatformOpeningIdent } from "./platform-opening-ident"
import { PLATFORM_CLOSING_DURATION_MS } from "../core/platform-opening"
import { shouldLoopSceneVideo } from "./scene-video-playback"
import { ShowThemeScope } from "./show-themes/context"
import { ScoredWinnerStage } from "./tadazz-show/WinnerCelebration"
import { FamilyMixupEvent } from "./family-mixup/FamilyMixupScene"
import { TadazzSceneTitleScreen } from "./tadazz-show/native-scene-screens"
import { TadazzV4StageAdapter } from "./tadazz-show/TadazzV4StageAdapter"
import { FULL_SHOW_SCENES } from "./tadazz-v4/FullShowScenes"
import { TadazzV4Stage } from "./tadazz-v4/TadazzV4Stage"
import type { TadazzV4Data, TadazzV4Scene } from "./tadazz-v4/types"
import { showsJoinScreenLogo } from "../core/product-branding"
import { NativeGameSurface } from "../../../packages/web/src/features/game/components/tadazz-show/NativeGameLayout"

// Every registered design and public game is listed from its registry, so a new
// one is held to these rules without being named here.
const themes = showThemeRegistry.list()
const allThemes = themes.map(
  (theme) => [`${theme.id}@${theme.version}`, theme] as const,
)
const games = [
  ...publicDemoCatalogue.map(
    ({ id }) => [id, getPublicDemo(id)?.show] as const,
  ),
  ["staff-party", staffEditableShow()] as const,
]

const i18n = i18next.createInstance()
await i18n.init({ lng: "en", resources: { en: { translation: {} } } })

function inTheme(theme: (typeof themes)[number], child: ReactElement) {
  return renderToStaticMarkup(
    createElement(
      I18nextProvider,
      { i18n },
      createElement(
        ShowThemeScope,
        {
          theme: resolveShowTheme({
            selection: { id: theme.id, version: theme.version, overrides: {} },
            role: "spectator",
          }),
        },
        child,
      ),
    ),
  )
}

const count = (html: string, pattern: RegExp) =>
  html.match(pattern)?.length ?? 0

describe.each(allThemes)("answer cards in %s", (_, theme) => {
  const paint = (scene: TadazzV4Scene, extra: Partial<TadazzV4Data> = {}) =>
    inTheme(
      theme,
      createElement(TadazzV4Stage, {
        initialScene: scene,
        reducedMotion: true,
        initialData: {
          question: "Which answer?",
          questionKey: "rules",
          number: 1,
          answerCount: 4,
          answers: ["Yes", "No", "Maybe", "Never"].map((title) => ({ title })),
          counts: [55, 25, 15, 5],
          percentages: [55, 25, 15, 5],
          cardsAlreadyOnStage: true,
          questionAlreadyOnStage: true,
          resultElapsedMs: 9000,
          ...extra,
        },
      }),
    )

  it("sizes all answers as one group while voting and in the results", () => {
    for (const scene of ["countdown", "survey-results"] as const) {
      const html = paint(scene)
      expect(count(html, /data-stage-answer-group=""/gu)).toBe(1)
      expect(count(html, /data-stage-answer-copy=""/gu)).toBe(4)
    }
  })

  it.each<[string, Partial<TadazzV4Data>]>([
    ["scored", { mode: "quiz", solutions: [0] }],
    ["opinion", { mode: "survey" }],
  ])(
    "fills the card body, not a separate bar, for %s results",
    (_kind, extra) => {
      const html = paint("survey-results", extra)
      expect(
        count(html, /data-full-card-result-fill|class="[^"]*\bsb-fill\b/gu),
      ).toBe(4)
      expect(html).not.toMatch(
        /class="[^"]*\b(?:result-bar|tdz-answer-card__track)\b/u,
      )
    },
  )
})

describe.each(allThemes)("winner and closing in %s", (_, theme) => {
  it("celebrates the real winner with one trophy or supplied film and confetti", () => {
    const html = inTheme(
      theme,
      createElement(ScoredWinnerStage, {
        names: ["Nava"],
        score: "430 points",
        themeId: theme.id,
      }),
    )
    expect(html).toContain("Nava")
    expect(html).toContain("430 points")
    // A supplied winner film already holds its own turning trophy and confetti.
    const film =
      /data-(?:big12-motion|perfect-pair|through-years|world)-winner=""/u.test(
        html,
      )
    expect(count(html, /data-winner-confetti=""/gu)).toBe(film ? 0 : 1)
    expect(html).toMatch(
      film || theme.id === "birthday-spotlight"
        ? /winner[^"]*\.(?:jpg|webp|mp4)/iu
        : /tdz-winner-trophy-model/u,
    )
  })

  it("ends on one held curtain with the contact details", () => {
    const html = inTheme(
      theme,
      createElement(
        PlatformClosingBoundary,
        { elapsedMs: PLATFORM_CLOSING_DURATION_MS * 10 },
        createElement("section", null, "Themed finale"),
      ),
    )
    expect(count(html, /data-testid="platform-game-closing"/gu)).toBe(1)
    expect(count(html, /data-testid="platform-closing-contact"/gu)).toBe(1)
    expect(html).toContain("Email us for your next gameshow: hello@tadazz.com")
  })
})

// The Tadazz logo opens a game and signs its closing curtain, nothing else.
// The last file name is a story stage picture with the logo painted into it.
const tadazzLogo =
  /tadazz-brand-logo|b789ffb48c74e55d|7ff12046cb1aac7b|fef87578b7d57eae|alt="TADAZZ!?"|>TADA(?:ZZ!?)?</iu
const coverScenes: TadazzV4Scene[] = ["company-opening", "grand-opening"]
const gameScenes: TadazzV4Scene[] = [
  "question",
  "question-image",
  "picture-answers",
  "voting-open",
  "countdown",
  "vote-locked",
  "chosen",
  "survey-results",
  "top-pick",
  "leaderboard",
  "round-recap",
  "interlude",
  "z-wipe",
  ...FULL_SHOW_SCENES.filter((scene) => !coverScenes.includes(scene)),
]

describe.each(allThemes)("Tadazz logo in %s", (_, theme) => {
  const paint = (scene: TadazzV4Scene) =>
    inTheme(
      theme,
      createElement(TadazzV4Stage, {
        initialScene: scene,
        reducedMotion: true,
        initialData: {
          title: "Friday show",
          question: "Which answer?",
          questionKey: "logo",
          number: 1,
          round: 1,
          answers: ["Yes", "No"].map((title) => ({ title })),
          teams: [{ name: "Nava", score: 430 }],
        },
      }),
    )

  it.each(gameScenes)("is not on the %s screen", (scene) => {
    expect(paint(scene)).not.toMatch(tadazzLogo)
  })

  // The finale once drew the title twice, under a logo that is now gone.
  it("shows the author's finale title exactly once", () => {
    const html = paint("grand-finale")
    expect(count(html, /Friday show/gu)).toBe(1)
    expect(html).toContain(">Friday show<")
  })

  // Some designs replace this screen with their own film, such as the halfway
  // film of Around the World 1.2.0.
  it("is not on a round title or midpoint screen", () => {
    const html = inTheme(
      theme,
      createElement(TadazzSceneTitleScreen, {
        scene: { id: "midpoint", kind: "transition", title: "Halfway there" },
      }),
    )
    expect(html).toContain("Halfway")
    expect(html).not.toMatch(tadazzLogo)
  })

  it("is not on the winner screen, only on the closing curtain", () => {
    const stage = inTheme(
      theme,
      createElement(TadazzV4StageAdapter, { reducedMotion: true }),
    )
    // The stage keeps its intro and finale mounted; only the intro has the logo.
    expect(stage).toContain('data-testid="tadazz-finale-screen"')
    expect(
      stage.replace(
        /<link rel="preload"[^>]*>|<img[^>]*class="tz-intro-logo"[^>]*>/gu,
        "",
      ),
    ).not.toMatch(tadazzLogo)
    const winner = createElement(ScoredWinnerStage, {
      names: ["Nava"],
      score: "430 points",
      themeId: theme.id,
    })
    expect(inTheme(theme, winner)).not.toMatch(tadazzLogo)
    expect(
      inTheme(
        theme,
        createElement(
          PlatformClosingBoundary,
          { elapsedMs: PLATFORM_CLOSING_DURATION_MS },
          winner,
        ),
      ),
    ).toMatch(tadazzLogo)
  })

  it("leaves the native game surface when the game starts", () => {
    const surface = (beforeGame: boolean) =>
      inTheme(
        theme,
        createElement(NativeGameSurface, {
          beforeGame,
          theme: resolveShowTheme({
            selection: { id: theme.id, version: theme.version, overrides: {} },
            role: "spectator",
          }),
        }),
      )
    expect(surface(true)).toMatch(tadazzLogo)
    expect(surface(false)).not.toMatch(tadazzLogo)
  })
})

describe("Family Mix-Up shared show scenes", () => {
  const family = themes.filter(({ id }) => id === "family-mixup")

  it.each(FULL_SHOW_SCENES.map((scene) => [scene]))("styles %s", (scene) => {
    expect(family.length).toBeGreaterThan(0)

    for (const theme of family) {
      const html = inTheme(
        theme,
        createElement(TadazzV4Stage, {
          initialScene: scene,
          reducedMotion: true,
          initialData: { title: "Friday show" },
        }),
      )
      // Every rule for these scenes is scoped to this root.
      expect(html).toMatch(/class="full-show-root[ "]/u)
    }
  })
})

describe("Tadazz logo ownership", () => {
  it("stays on the Family Mix-Up cover but not on its later screens", () => {
    const family = themes.findLast(({ id }) => id === "family-mixup")
    if (!family) {
      throw new Error("Family Mix-Up is not registered")
    }
    const event = (kind: "opening" | "transition" | "closing") =>
      inTheme(
        family,
        createElement(FamilyMixupEvent, {
          scene: { id: kind, kind, title: "Our show" },
        }),
      )
    expect(event("opening")).toMatch(tadazzLogo)
    expect(event("transition")).not.toMatch(tadazzLogo)
    expect(event("closing")).not.toMatch(tadazzLogo)
    // The name beside the logo sat on the light bulbs once the logo had gone.
    expect(event("opening")).toContain('class="fm-brand"')
    expect(event("transition")).not.toContain('class="fm-brand"')
  })

  it.each([true, false])(
    "opens every game (reduced motion %s)",
    (reducedMotion) => {
      const ident = createElement(PlatformOpeningIdent, {
        elapsedMs: 1000,
        paused: true,
        reducedMotion,
      })
      expect(renderToStaticMarkup(ident)).toMatch(tadazzLogo)
    },
  )

  it.each<[string | undefined, string | undefined, boolean]>([
    [undefined, undefined, true],
    ["SHOW_ROOM", undefined, true],
    ["SHOW_ROOM", "lobby", true],
    ["WAIT", "lobby", true],
    ["WAIT", undefined, false],
    ["WAIT", "answers", false],
    [undefined, "question", false],
    ["SHOW_START", "prepared", false],
    ["SELECT_ANSWER", "answers", false],
    ["SHOW_LEADERBOARD", "leaderboard", false],
    ["FINISHED", "finished", false],
  ])("status %s in phase %s: %s", (status, phase, shown) => {
    expect(showsJoinScreenLogo(status, phase)).toBe(shown)
  })

  // Published packages cannot change. A new package version may draw the logo on
  // its own opening cover, which starts the game, and on no other screen.
  it("is drawn by new theme package versions on the opening only", () => {
    const published = new Set([
      "number-quest-original/1.2.0",
      "office-plot-twist-original/1.0.0",
      "office-plot-twist-original/1.0.1",
      "staff-party-original/1.0.0",
      "staff-party-original/1.1.0",
      "staff-party-original/1.2.0",
      "staff-party-original/1.2.1",
      "time-travellers-original/1.0.0",
    ])
    const packages = new URL("../../theme-packages/", import.meta.url)
    const logo =
      /tadazz-(?:brand|logo)|7ff12046cb1aac7b|["'>]TADA(?:ZZ!?)?["'<]/iu
    const drawing = readdirSync(packages, { recursive: true, encoding: "utf8" })
      .map((file) => file.replaceAll("\\", "/"))
      .filter(
        (file) =>
          /\/src\/.*\.tsx?$/u.test(file) && !file.includes("node_modules"),
      )
      .filter((file) => !published.has(file.split("/").slice(0, 2).join("/")))
      .flatMap((file) => {
        // One part per top-level component: <Brand> counts where it is used.
        const parts = readFileSync(new URL(file, packages), "utf8")
          .split(/^(?=(?:export default |export )?function )/mu)
          .map((source) => ({
            name: /^(?:export default |export )?function (\w+)/u.exec(
              source,
            )?.[1],
            source,
          }))

        return parts
          .filter(
            ({ name, source }) =>
              name !== "Brand" &&
              (logo.test(source) || /<Brand\b/u.test(source)),
          )
          .map(({ name }) => `${file}#${name}`)
      })
    expect(drawing).toEqual([
      "staff-party-original/1.3.0/theme/src/entry.tsx#Opening",
    ])
  })

  // The opening picture once pushed the title below the bottom edge of a 16:9
  // screen, and long titles were cut. The browser check that measures this is
  // qa/theme-package-fit/browser-check.mjs.
  it("keeps the Staff Party title and the Office music credit inside the screen", () => {
    const read = (file: string) =>
      readFileSync(
        new URL(`../../theme-packages/${file}`, import.meta.url),
        "utf8",
      )
    const staff = read("staff-party-original/1.3.0/theme/src/style.css")
    const entry = read("staff-party-original/1.3.0/theme/src/entry.tsx")
    const picture = /\.sp-cover-artwork \{[^}]*\}/u.exec(staff)?.[0]
    expect(picture).toContain("flex: 1 1 0;")
    expect(staff).not.toMatch(/\.sp-cover-artwork img \{[^}]*max-height/u)
    const sizes = [
      ...staff.matchAll(
        /\.(?:sp-cover-title|sp-round-motion-title\)) \{[^}]*?font-size: ([^;]+);/gu,
      ),
    ].map(([, size]) => size)
    expect(sizes).toHaveLength(3)
    for (const size of sizes) {
      expect(size).toContain("var(--sp-title-fit, 1)")
    }
    expect(entry.match(/<MotionTitle title=/gu)).toHaveLength(2)
    expect(entry).toContain('className="sp-cover-copy" style={titleFit(title)}')

    const office = read("office-plot-twist-original/1.0.3/theme/src/style.css")
    const credit = /\.atelier-music-credit\{[^}]*?bottom:([\d.]+)cqw/u.exec(
      office,
    )
    expect(Number(credit?.[1])).toBeGreaterThanOrEqual(3)
  })

  // A light frame in a dark page is painted solid white, which hides the film.
  it("keeps the theme frame transparent while a film plays behind it", () => {
    const host = readFileSync(
      new URL("./package-runtime/ThemeSandboxHost.tsx", import.meta.url),
      "utf8",
    )
    expect(host).toContain('...(motionPlate ? { colorScheme: "light" } : {}),')
  })
})

describe.each(games)("authored scenes of %s", (_, show) => {
  if (!show) {
    throw new Error("Public game has no show")
  }

  it("loops its films except openings, closings and films that lead on", () => {
    for (const card of show.cards) {
      const leadsOn = "advance" in card && card.advance === "onMediaEnd"
      expect(shouldLoopSceneVideo(card.kind, leadsOn)).toBe(
        !["opening", "closing"].includes(card.kind) && !leadsOn,
      )
    }
  })

  it("skips a film stage that was never configured", () => {
    const empty = {
      key: "EMPTY_FILM",
      kind: "media",
      mediaUrl: "",
      mediaType: "video",
      durationMs: 5000,
      advance: "onMediaEnd",
    }
    const chapters = compileFullShowPreviewTimeline({
      ...show,
      cards: [...show.cards, empty],
    })
    expect(
      chapters.some(({ authoredKey }) => authoredKey === "EMPTY_FILM"),
    ).toBe(false)
  })
})

describe("stage lettering", () => {
  const luminance = (color: string) => {
    const short = /^#([\da-f]{3})[\da-f]?$/iu.exec(color)?.[1]
    const hex = short
      ? [...short].map((digit) => digit + digit).join("")
      : /^#([\da-f]{6})/iu.exec(color)?.[1]
    if (!hex) {
      return 1
    }

    const [red, green, blue] = [0, 2, 4].map(
      (index) => Number.parseInt(hex.slice(index, index + 2), 16) / 255,
    )

    return red * 0.2126 + green * 0.7152 + blue * 0.0722
  }
  const layers = (value: string) => {
    let depth = 0

    return [...value]
      .map((char) => {
        depth += Number(char === "(") - Number(char === ")")

        return char === "," && depth === 0 ? "\n" : char.replace("\n", " ")
      })
      .join("")
      .split("\n")
  }
  const root = new URL("./", import.meta.url)
  const sheets = readdirSync(root, { recursive: true, encoding: "utf8" })
    // Generated 1:1 from the archived motion reference, for the rollback kit only.
    .filter(
      (file) =>
        file.endsWith(".css") && !file.endsWith("tadazz-motion-kit.css"),
    )
    .map((file) => file.replaceAll("\\", "/"))

  it.each(sheets)("%s has no coloured glow behind text", (file) => {
    const css = readFileSync(new URL(file, root), "utf8")
    const glows = [...css.matchAll(/text-shadow:([^;}]+)/gu)]
      .flatMap(([, value]) => layers(value))
      .map((layer) => layer.trim())
      .filter((layer) => {
        const color = /^0 0 (?!0(?:px)?\s)\S+\s+(.+)$/su.exec(layer)?.[1]

        return color !== undefined && luminance(color) > 0.12
      })
    expect(glows).toEqual([])
  })
})
