import { celebrationAudienceText } from "../celebration-placeholders"
import { createHash } from "node:crypto"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vitest"
import { authoredBig12Round } from "../big12-scene"
import { tadaShowV1Schema } from "../show-authoring-schema"
import {
  showThemeRegistry,
  createShowThemeRegistry,
} from "../show-themes/registry"
import { resolveShowTheme } from "../show-themes/resolve"
import { bundledGalleryThemes } from "../show-themes/bundled-gallery-themes"
import { isApprovedThemeId } from "../show-themes/approved-theme-versions"
import { normalizeApplicationPreviewDraft } from "./application-preview-input"
import {
  celebrationGame,
  celebrationGames,
  celebrationShow,
} from "./celebration-games"
import { occasionExamples } from "./occasion-games"
import {
  authoredDemoCatalogue,
  getAuthoredDemo,
  getPublicDemo,
  publicDemoCatalogue,
  publishedGameIds,
} from "./public-demo-catalogue"

// These eight authored catalogue identities predate the School 1.1 renderer.
// A renderer family ID does not create or withdraw a standalone catalogue game.
const originalDemoIds = [
  "royal-quiz",
  "neon-arcade",
  "retro-tv",
  "magic-storybook",
  "crystal-future",
  "carnival-pop",
  "sports-arena",
  "mystery-noir",
] as const

describe("published gallery games", () => {
  it("binds every gallery slot and every required audience to a real authored game", () => {
    expect(authoredDemoCatalogue.map((game) => game.id)).toEqual([
      "great-guessoff",
      "crowd",
      "quiz",
      "story",
      "picture",
      "truth",
      "finale",
      "family",
      "classroom",
      "team",
      ...celebrationGames.map(({ id }) => id),
      ...occasionExamples.map(([id]) => id),
      "family-mixup",
      "office-plot-twist",
      ...originalDemoIds,
    ])
    expect(publicDemoCatalogue.map((game) => game.id)).toEqual([
      ...publishedGameIds,
    ])
    expect(publicDemoCatalogue.map((game) => game.id)).toEqual([
      "great-guessoff",
      "story",
      "family-mixup",
      "perfect-pair",
      "birthday-spotlight",
      "through-the-years",
      "the-big-12",
      "classroom",
      "number-quest",
      "time-travellers",
      "around-the-world",
      "royal-quiz",
      "mystery-noir",
      "office-plot-twist",
    ])
    for (const game of authoredDemoCatalogue) {
      if (!(publishedGameIds as readonly string[]).includes(game.id)) {
        expect(getPublicDemo(game.id)).toBeUndefined()
      }
    }
    expect(getPublicDemo("private-customer-game")).toBeUndefined()
  })

  it.each([
    ["royal-quiz", "The Crown Challenge"],
    ["mystery-noir", "The Midnight Case"],
  ] as const)(
    "restores %s exactly once without changing its authored show",
    (id, title) => {
      const original = getAuthoredDemo(id)!
      const restored = getPublicDemo(id)!
      expect(publicDemoCatalogue.filter((game) => game.id === id)).toHaveLength(
        1,
      )
      expect(restored.metadata.title).toBe(title)
      expect(restored.show).toEqual(original.show)
      expect(restored.show.defaults.showTheme).toEqual({
        id,
        version: "1.1.0",
        overrides: {},
      })
      expect(restored.metadata.coverUrl).toBe(
        `/tadazz-show/originals/${id}/1.1.0/poster.webp`,
      )
    },
  )

  it.each(publicDemoCatalogue)(
    "admits $id as a complete public native preview with no customer data",
    (metadata) => {
      const demo = getPublicDemo(metadata.id)
      expect(demo).toBeDefined()

      if (!demo) {
        throw new Error("Missing public sample")
      }

      const show = tadaShowV1Schema.parse(demo.show)
      expect(show.posterUrl).toBe(demo.metadata.coverUrl)
      const questions = show.cards.filter(
        (card) => card.kind === "quiz" || card.kind === "survey",
      )
      expect(questions).toHaveLength(metadata.questionCount)
      expect(questions.length).toBeGreaterThanOrEqual(5)

      if (metadata.id === "story") {
        expect(show.posterUrl).toBe("/tadazz-show/story-20261219/cover.jpg")
        expect(show.defaults?.showTheme).toMatchObject({
          id: "story-builder",
          version: "1.3.0",
        })
        expect(show.cards[0]).toMatchObject({
          kind: "animation",
          preset: "grand-opening",
        })
        expect(show.cards.at(-1)).toMatchObject({
          kind: "animation",
          preset: "grand-finale",
        })
        expect(questions).toHaveLength(10)
        expect(questions.every((card) => card.kind === "survey")).toBe(true)
        expect(
          show.cards.filter(
            (card) => card.kind === "animation" && card.preset === "story-live",
          ),
        ).toMatchObject([{ round: 1 }, { round: 2 }])
      } else {
        expect(show.cards[0].kind).toBe("opening")
        if (metadata.id === "birthday-spotlight") {
          expect(show.cards.at(-1)).toMatchObject({
            key: "tribute",
            kind: "transition",
            birthday: { kind: "tribute", enabled: false },
          })
          expect(show.cards.some((card) => card.kind === "closing")).toBe(false)
        } else if (metadata.id === "perfect-pair") {
          expect(show.cards.at(-1)).toMatchObject({
            key: "tribute",
            kind: "transition",
            perfectPair: { kind: "tribute", enabled: true },
          })
          expect(show.cards.some((card) => card.kind === "closing")).toBe(false)
        } else if (metadata.id === "through-the-years") {
          expect(show.cards.at(-1)).toMatchObject({
            key: "tribute",
            kind: "transition",
            throughTheYears: "tribute",
          })
          expect(show.cards.some((card) => card.kind === "closing")).toBe(false)
        } else if (metadata.id === "the-big-12") {
          expect(show.cards.at(-1)).toMatchObject({
            key: "tribute",
            kind: "transition",
          })
          expect(show.cards.some((card) => card.kind === "closing")).toBe(false)
        } else {
          expect(show.cards.at(-1)?.kind).toBe("closing")
        }
      }

      expect(show.settings).toEqual([])
      expect(show.note).toBeUndefined()
      expect(
        show.cards.some((card) => "note" in card && Boolean(card.note)),
      ).toBe(false)
      const draft = normalizeApplicationPreviewDraft(
        {
          source: {
            kind: "published-demo",
            catalogueId: metadata.id,
            immutableRevision: "a".repeat(64),
          },
          show,
          assets: [],
        },
        { locale: "en", role: "spectator", reducedMotion: true },
      )
      expect(draft.show.defaults?.showTheme?.id).toBe(metadata.themeId)
    },
  )

  it.each(celebrationGames)(
    "preserves the four authored rounds in $id",
    (game) => {
      const sample = getPublicDemo(game.id)

      if (!sample) {
        throw new Error("Missing celebration")
      }

      const show = tadaShowV1Schema.parse(sample.show)
      const questionCards = show.cards.filter(
        (card) => card.kind === "quiz" || card.kind === "survey",
      )
      expect(questionCards.map(({ question }) => question)).toEqual(
        game.questions.map((question) =>
          celebrationAudienceText(question, game.id),
        ),
      )
      const registry = createShowThemeRegistry()
      const permitted = new Set(
        registry
          .list()
          .flatMap((theme) => theme.assets.map((asset) => asset.url)),
      )
      for (const number of game.photos) {
        const card = questionCards[number - 1]
        expect(
          card.media?.type === "image" ||
            card.answers.every(
              (answer) => answer.imageUrl && answer.display !== "text",
            ),
          `${game.id}:${number}`,
        ).toBe(true)
      }
      for (const card of questionCards) {
        for (const url of [
          card.media?.url,
          ...card.answers.map((a) => a.imageUrl),
        ].filter(Boolean)) {
          expect(permitted.has(url!), url).toBe(true)
          expect(url).toMatch(
          game.id === "through-the-years"
            ? /^\/tadazz-show\/(?:gallery\/|celebrations\/through-the-years\/)/
            : /^\/tadazz-show\/gallery\//,
        )
        }
      }
      expect(JSON.stringify(show)).not.toMatch(
        /Freund|Castlewood|Spielman|\bChani\b|\bChanie\b|\/media\//iu,
      )
      expect(
        questionCards
          .filter((card) => card.kind === "survey")
          .map(({ key }) => key),
      ).toEqual(game.polls.map((number) => `question-${number}`))
      expect(
        show.cards.filter((card) => card.kind === "leaderboard"),
      ).toHaveLength(4)
      const finalKeys = [
        "results-are-in",
        "final-podium",
        "celebration-finale",
        "tribute",
        ...([
          "birthday-spotlight",
          "perfect-pair",
          "the-big-12",
          "through-the-years",
        ].includes(game.id)
          ? []
          : ["closing"]),
      ]
      expect(
        show.cards.slice(-finalKeys.length).map((card) => card.key),
      ).toEqual(finalKeys)
    },
  )

  it("preserves the native Bas Mitzvah round sequence and legacy authored keys", () => {
    const show = tadaShowV1Schema.parse(getPublicDemo("the-big-12")!.show)
    const questions = show.cards.flatMap((card, index) =>
      card.kind === "quiz" || card.kind === "survey"
        ? [authoredBig12Round(show.cards.slice(0, index))]
        : [],
    )
    expect(questions).toEqual(
      [1, 2, 3, 4].flatMap((round) => Array<number>(5).fill(round)),
    )
    expect(
      authoredBig12Round([
        { kind: "transition", key: "round-2" },
        { kind: "transition", key: "one-last-question" },
      ]),
    ).toBe(2)
    expect(show.cards.find((card) => card.key === "tribute")).toMatchObject({
      kind: "transition",
      title: "Mazal Tov!",
    })
  })

  it("keeps Bas Mitzvah Torah answers accurate and personal facts editable", () => {
    const game = celebrationGame("the-big-12")!
    const { cards } = celebrationShow(game, { editable: true })
    const q12 = cards.find((card) => card.key === "question-12")
    const q13 = cards.find((card) => card.key === "question-13")
    expect(q12).toMatchObject({ kind: "quiz", correctAnswers: [1] })
    expect(q13).toMatchObject({ kind: "quiz", correctAnswers: [2] })

    const expectedEditableNote = () => {
      const matcher: unknown = expect.stringContaining(
        "confirm the correct answer",
      )

      return matcher
    }

    expect(cards.find((card) => card.key === "question-20")).toMatchObject({
      kind: "quiz",
      note: expectedEditableNote(),
    })
    expect(
      cards
        .filter((card) => card.kind === "survey")
        .every(
          (card) => card.maxPoints === 0 && card.correctAnswers?.length === 0,
        ),
    ).toBe(true)
  })

  it("keeps great-guessoff demo captions concise without non-JSON undefined values", () => {
    const poster = getPublicDemo("great-guessoff")?.show.posterUrl
    expect(poster).toBe("/tadazz-show/great-guessoff/cover.webp")
    const cover = readFileSync(
      join(import.meta.dirname, "../../../../packages/web/public", poster!),
    )
    expect(createHash("sha256").update(cover).digest("hex")).toBe(
      "2cbe73868b5a6a0f67039ccf6603b73cb2d6abf6d48d75d2760ef1d6d21960b6",
    )
    const show = getPublicDemo("great-guessoff")?.show
    expect(show).toBeDefined()
    const opening = show?.cards.find((card) => card.kind === "opening")
    const transition = show?.cards.find((card) => card.kind === "transition")
    const closing = show?.cards.find((card) => card.kind === "closing")
    expect(opening).not.toHaveProperty("subtitle")
    expect(transition).not.toHaveProperty("description")
    expect(closing).not.toHaveProperty("subtitle")
    expect(transition).toMatchObject({ title: "Round 2" })
  })

  it("preserves the legacy catalogue and extends exactly six original shows to eighteen rounds", () => {
    expect(
      authoredDemoCatalogue
        .slice(0, 10)
        .reduce((total, item) => total + item.questionCount, 0),
    ).toBe(79)
    expect(
      authoredDemoCatalogue.find((item) => item.id === "family-mixup"),
    ).toMatchObject({
      id: "family-mixup",
      themeId: "family-mixup",
      questionCount: 48,
      coverUrl: "/tadazz-show/family-mixup/poster-jewish-20261203.webp",
    })
    expect(
      authoredDemoCatalogue
        .slice(-originalDemoIds.length)
        .map((item) => item.id),
    ).toEqual(originalDemoIds)
    expect(new Set(authoredDemoCatalogue.map((item) => item.id)).size).toBe(
      authoredDemoCatalogue.length,
    )
    expect(
      authoredDemoCatalogue
        .slice(-originalDemoIds.length)
        .map(({ id, questionCount }) => [id, questionCount]),
    ).toEqual([
      ["royal-quiz", 18],
      ["neon-arcade", 18],
      ["retro-tv", 18],
      ["magic-storybook", 18],
      ["crystal-future", 6],
      ["carnival-pop", 6],
      ["sports-arena", 18],
      ["mystery-noir", 18],
    ])
  })

  it.each(originalDemoIds)(
    "%s has real checkpoints after each third and preserves the public master",
    (id) => {
      const demo = getAuthoredDemo(id)!
      const show = tadaShowV1Schema.parse(demo.show)
      let answered = 0
      const checkpoints: number[] = []
      const recaps: number[] = []
      const transitions: number[] = []
      for (const card of show.cards) {
        if (card.kind === "quiz" || card.kind === "survey") {
          answered += 1
        }

        if (card.kind === "leaderboard") {
          checkpoints.push(answered)
        }

        if (card.kind === "answerRecap") {
          recaps.push(answered)
        }

        if (card.kind === "transition") {
          transitions.push(answered)
        }
      }
      const approved = isApprovedThemeId(id)
      expect(checkpoints).toEqual(approved ? [6, 12, 18] : [2, 4, 6])
      expect(recaps).toEqual(id === "magic-storybook" ? [6, 12, 18] : [])
      expect(transitions).toEqual(approved ? [0, 6, 12] : [2, 4])
      expect(new Set(show.cards.map((card) => card.key)).size).toBe(
        show.cards.length,
      )
      expect(demo.metadata.coverUrl).toBe(
        approved
          ? `/tadazz-show/originals/${id}/1.1.0/poster.webp`
          : `/tadazz-show/originals/${id}/poster.png`,
      )
      expect(show.defaults?.showTheme?.id).toBe(id)
      expect(show.defaults?.showTheme?.version).toBe(
        approved ? "1.1.0" : "1.0.0",
      )
      demo.show.cards.splice(1, 3)
      demo.show.title = "Private edits"

      const expectedCardCount = () => {
        if (id === "magic-storybook") {
          return 29
        }

        if (approved) {
          return 26
        }

        return 13
      }

      expect(getAuthoredDemo(id)?.show.cards).toHaveLength(expectedCardCount())
      expect(getAuthoredDemo(id)?.show.title).not.toBe("Private edits")
    },
  )

  it("keeps classroom on its eight-question public source and exact School 1.1 revision", () => {
    const demo = getPublicDemo("classroom")!
    const original = structuredClone(demo.show)
    const show = tadaShowV1Schema.parse(demo.show)
    expect(getAuthoredDemo("school-files")).toBeUndefined()
    expect(getPublicDemo("school-files")).toBeUndefined()
    expect(demo.metadata).toMatchObject({
      id: "classroom",
      title: "School Files",
      themeId: "school-files",
      questionCount: 8,
      coverUrl: "/tadazz-show/school-files/poster.png",
    })
    expect(show.defaults?.showTheme).toEqual({
      id: "school-files",
      version: "1.1.0",
      overrides: {},
    })
    expect(show.cards.map((card) => card.key)).toEqual([
      "welcome",
      "maths",
      "language",
      "science",
      "geometry",
      "halfway",
      "fractions",
      "science-sky",
      "time",
      "reflection",
      "final-scores",
      "thank-you",
    ])
    const questions = show.cards.filter(
      (card) => card.kind === "quiz" || card.kind === "survey",
    )
    expect(
      questions.map((card) => [
        card.key,
        card.kind,
        card.timeSeconds,
        card.maxPoints,
      ]),
    ).toEqual([
      ["maths", "quiz", 25, 1000],
      ["language", "quiz", 25, 1000],
      ["science", "quiz", 25, 1000],
      ["geometry", "quiz", 25, 1000],
      ["fractions", "quiz", 25, 1000],
      ["science-sky", "quiz", 25, 1000],
      ["time", "quiz", 25, 1000],
      ["reflection", "survey", 25, 0],
    ])
    demo.show.cards.splice(1, 3)
    demo.show.title = "Private School edits"
    expect(getPublicDemo("classroom")?.show).toEqual(original)
  })

  it("gives each editor/import caller an independent copy of the public master", () => {
    const first = getPublicDemo("family-mixup")

    if (!first) {
      throw new Error("Missing family sample")
    }

    first.show.title = "Private customisation"
    first.show.cards.splice(0, 3)
    const second = getPublicDemo("family-mixup")
    expect(second?.show.title).toBe("The Great Family Mix-Up!")
    expect(
      second?.show.cards.filter(
        (card) => card.kind === "quiz" || card.kind === "survey",
      ),
    ).toHaveLength(48)
  })

  it("uses labelled, real picture assets and preserves the existing Guess-off illustrations", () => {
    for (const id of ["picture", "great-guessoff"]) {
      const demo = getAuthoredDemo(id)

      if (!demo) {
        throw new Error("Missing illustrated sample")
      }

      const images = demo.show.cards.flatMap((card) =>
        card.kind === "quiz" || card.kind === "survey"
          ? card.answers.filter((answer) => answer.imageUrl)
          : [],
      )
      expect(images.length).toBe(id === "picture" ? 32 : 8)
      for (const answer of images) {
        expect(answer.display).toBe("both")
        expect(answer.alt).toBe(answer.text)
        expect(answer.imageUrl).toMatch(
          /^\/tadazz-show\/(gallery|great-guessoff)\//u,
        )
      }
    }
  })
})

it("starts Time Travellers without the removed ancient civilisation question", () => {
  const demo = getPublicDemo("time-travellers")
  const questions = demo?.show.cards.filter((card) => card.kind === "quiz")

  expect(JSON.stringify(demo?.show)).not.toMatch(/ancient civili[sz]ation/iu)
  expect(questions).toHaveLength(7)
  expect(demo?.metadata.questionCount).toBe(7)
  expect(questions?.[0].key).toBe("movable-type")
})

describe("site-wide gallery themes", () => {
  it("makes all nine distinct themes available in every account registry and every game role", () => {
    const registry = createShowThemeRegistry()
    const educationIds = ["number-quest", "time-travellers", "around-the-world"]
    const educationThemes = registry
      .listLatest()
      .filter((theme) => educationIds.includes(theme.id))
    const legacyEducationThemes = bundledGalleryThemes.filter(
      (theme) => educationIds.includes(theme.id) && theme.version === "1.0.0",
    )
    expect(legacyEducationThemes).toHaveLength(3)
    expect(educationThemes).toHaveLength(3)
    expect(
      new Set(educationThemes.map((theme) => theme.posterAssetId)).size,
    ).toBe(3)
    expect(
      new Set(educationThemes.map((theme) => theme.tokens.background)).size,
    ).toBe(3)
    for (const definition of bundledGalleryThemes) {
      for (const role of ["manager", "player", "spectator"] as const) {
        const theme = resolveShowTheme({
          selection: {
            id: definition.id,
            version: definition.version,
            overrides: {},
          },
          role,
          registry,
        })
        expect(theme.definition.id).toBe(definition.id)
        expect(theme.definition.version).toBe(definition.version)
        expect(theme.diagnostics).toEqual([])
      }
      for (const locale of [
        "en",
        "fr",
        "de",
        "es",
        "it",
        "ja",
        "tr",
        "vi",
        "he",
      ] as const) {
        expect(
          definition.localizations?.[locale]?.[definition.nameKey],
        ).toBeTruthy()
        expect(
          definition.localizations?.[locale]?.[definition.descriptionKey],
        ).toBeTruthy()
      }
    }
  })

  it("binds the original artwork to exact deployable bytes", () => {
    const assets = new Map(
      showThemeRegistry
        .list()
        .flatMap((theme) => theme.assets)
        .filter(
          (asset) =>
            asset.url.startsWith("/tadazz-show/gallery/") ||
            asset.url.startsWith("/tadazz-show/great-guessoff/"),
        )
        .map((asset) => [asset.url, asset]),
    )
    expect(assets.size).toBeGreaterThanOrEqual(33)
    for (const asset of assets.values()) {
      const bytes = readFileSync(
        join(import.meta.dirname, "../../../../packages/web/public", asset.url),
      )
      expect(bytes.byteLength, asset.url).toBe(asset.bytes)
      expect(createHash("sha256").update(bytes).digest("hex"), asset.url).toBe(
        asset.sha256,
      )
    }
  })
})
