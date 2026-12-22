import { createHash } from "node:crypto"
import { readFileSync } from "node:fs"
import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it } from "vitest"
import {
  authoredShowToNativeBundleDraft,
  nativeBundleToAuthoredShow,
} from "../../core/show-authoring-convert"
import { compileFullShowPreviewTimeline } from "../../core/show-library/full-show-preview-timeline"
import { getPublicDemo } from "../../core/show-library/public-demo-catalogue"
import assets from "../../core/show-themes/around-the-world-assets.json" with { type: "json" }
import {
  aroundTheWorldClip,
  aroundTheWorldClosingTitle,
  isAroundTheWorldTheme,
} from "../../core/show-themes/around-the-world"
import { showThemeRegistry } from "../../core/show-themes/registry"
import { resolveShowTheme } from "../../core/show-themes/resolve"
import { TimelineRunner } from "../../gameplay/timeline-runner"
import { ShowThemeScope } from "../show-themes/context"
import { TadazzSceneTitleScreen } from "../tadazz-show/native-scene-screens"
import { TadazzQuestionTransition } from "../tadazz-show/question-transition"
import { ScoredWinnerStage } from "../tadazz-show/WinnerCelebration"
import { AroundTheWorldMotion, worldTitleLines } from "./AroundTheWorldMotion"

const authored = getPublicDemo("around-the-world")!.show
const selection = authored.defaults.showTheme!
const previous = { ...selection, version: "1.1.0" }

function render(
  element: Parameters<typeof renderToStaticMarkup>[0],
  chosen = selection,
) {
  return renderToStaticMarkup(
    createElement(
      ShowThemeScope,
      { theme: resolveShowTheme({ selection: chosen, role: "spectator" }) },
      element,
    ),
  )
}

describe("Around the World expedition design", () => {
  it("points the game at 1.2.0 and leaves the published versions without its art", () => {
    expect(selection).toMatchObject({ id: "around-the-world", version: "1.2.0" })
    const files = (version: string) =>
      showThemeRegistry
        .get("around-the-world", version)!
        .assets.map(({ url }) => url)
    expect(files("1.2.0").some((url) => url.includes("/1.2.0/"))).toBe(true)
    for (const version of ["1.0.0", "1.1.0"]) {
      expect(files(version).some((url) => url.includes("/1.2.0/"))).toBe(false)
      expect(isAroundTheWorldTheme({ id: "around-the-world", version })).toBe(
        false,
      )
    }
  })

  it("binds every declared asset to the bytes that ship", () => {
    const definition = showThemeRegistry.get("around-the-world", "1.2.0")!
    expect(assets.filter(({ kind }) => kind === "video")).toHaveLength(3)
    for (const asset of assets) {
      const data = readFileSync(
        new URL(`../../../../packages/web/public${asset.url}`, import.meta.url),
      )
      expect(definition.assets.some(({ url }) => url === asset.url)).toBe(true)
      expect(data.byteLength).toBe(asset.bytes)
      expect(createHash("sha256").update(data).digest("hex")).toBe(asset.sha256)
    }
  })

  it("keeps the eight questions, answers, order, timing and scoring", () => {
    const quiz = authored.cards.flatMap((card) =>
      card.kind === "quiz" ? [card] : [],
    )
    expect(
      quiz.map((card) => [
        card.key,
        card.question,
        card.answers.map(({ text }) => text).join("|"),
        card.correctAnswers,
      ]),
    ).toEqual([
      ["continent", "On which continent is Kenya?", "Asia|Africa|Europe|South America", [2]],
      ["city", "Which city is home to the Colosseum?", "Athens|Paris|Rome|Madrid", [3]],
      ["ocean", "What is the largest ocean on Earth?", "Pacific|Atlantic|Indian|Arctic", [1]],
      ["capital", "What is the capital of Japan?", "Osaka|Kyoto|Seoul|Tokyo", [4]],
      ["mountains", "Which mountain range runs along western South America?", "Alps|Andes|Himalayas|Rockies", [2]],
      ["equator", "What separates the Northern and Southern Hemispheres?", "Equator|Prime Meridian|Arctic Circle|Date Line", [1]],
      ["landmark", "In which country is the Taj Mahal?", "Italy|India|Egypt|Peru", [2]],
      ["river", "Which river runs through London?", "Danube|Nile|Seine|Thames", [4]],
    ])
    for (const card of quiz) {
      expect(card).toMatchObject({
        timeSeconds: 25,
        cooldownSeconds: 2,
        maxPoints: 1000,
        penalty: 0,
      })
    }
  })

  it("places the halfway film after question four and keeps its role through saving", () => {
    const native = authoredShowToNativeBundleDraft(authored).bundleDraft!
    const { timeline, scenes } = native.extras
    const clips = timeline.map((item) =>
      item.kind === "question"
        ? "question"
        : aroundTheWorldClip(selection, scenes[item.sceneId]),
    )
    const middle = clips.indexOf("midpoint")
    expect(clips[0]).toBe("opening")
    expect(clips.filter((clip) => clip === "midpoint")).toHaveLength(1)
    expect(
      clips.slice(0, middle).filter((clip) => clip === "question"),
    ).toHaveLength(4)
    expect(
      clips.slice(middle).filter((clip) => clip === "question"),
    ).toHaveLength(4)
    expect(nativeBundleToAuthoredShow(native).cards).toContainEqual(
      expect.objectContaining({
        kind: "transition",
        title: "The journey continues",
        aroundTheWorld: "midpoint",
      }),
    )
  })

  it("skips the halfway chapter when its title is cleared", () => {
    const show = {
      ...authored,
      cards: authored.cards.map((card) =>
        card.kind === "transition" ? { ...card, title: "" } : card,
      ),
    }
    expect(
      compileFullShowPreviewTimeline(show).some(
        (chapter) => chapter.authoredKey === "halfway",
      ),
    ).toBe(false)
    const { extras } = authoredShowToNativeBundleDraft(show).bundleDraft!
    const runner = new TimelineRunner(extras.timeline, extras.scenes)
    const kinds: (string | undefined)[] = []
    for (let index = 0; index < runner.length; index += 1) {
      kinds.push(runner.currentScene?.kind)
      if (runner.advance().done) break
    }
    expect(kinds).not.toContain("transition")
  })

  it("uses its films only for this version and yields to the organizer's media", () => {
    const opening = { kind: "opening", title: "Around the World" }
    expect(aroundTheWorldClip(selection, opening)).toBe("opening")
    expect(aroundTheWorldClip(previous, opening)).toBeUndefined()
    expect(
      aroundTheWorldClip(selection, { ...opening, mediaUrl: "/mine.mp4" }),
    ).toBeUndefined()
    expect(
      aroundTheWorldClip(selection, { ...opening, background: { url: "/a.jpg" } }),
    ).toBeUndefined()
  })

  it("plays the opening once onto its last frame and loops the other two films", () => {
    const held = render(
      createElement(AroundTheWorldMotion, {
        clip: "opening",
        elapsedMs: 60_000,
        reducedMotion: true,
      }),
    )
    expect(held).toContain("/motion/opening-end.webp")
    expect(AroundTheWorldMotion({ clip: "opening" }).props).toMatchObject({
      loop: false,
      loopTransitionPosterUrl: undefined,
    })
    for (const clip of ["midpoint", "winner"] as const) {
      // The seam poster covers each restart, so no black frame can show.
      expect(AroundTheWorldMotion({ clip }).props).toMatchObject({
        loop: true,
        videoUrl: expect.stringContaining(`/motion/${clip}.mp4`),
        loopTransitionPosterUrl: expect.stringContaining(
          `/motion/${clip}-end.webp`,
        ),
      })
    }
  })

  it("renders authored titles as live text, including Hebrew", () => {
    expect(worldTitleLines("Around the World")).toBe("Around\nthe World")
    const markup = render(
      createElement(TadazzSceneTitleScreen, {
        scene: { kind: "opening", title: "מסביב לעולם" },
        reducedMotion: true,
      }),
    )
    expect(markup).toContain("מסביב")
    expect(markup).toContain("לעולם")
    expect(markup).not.toContain("<video")
  })

  it("does not announce a top explorer when nobody won", () => {
    const winner = (names: string[]) =>
      render(createElement(ScoredWinnerStage, { names, title: "Top explorer" }))
    expect(winner(["Ava"])).toContain("Ava")
    expect(winner(["Ava"])).toContain("Top explorer")
    expect(winner([])).not.toContain('data-testid="tadazz-winner-name"')
    expect(aroundTheWorldClosingTitle("Top explorer", true)).toBe("Top explorer")
    expect(aroundTheWorldClosingTitle("Top explorer", false)).toBeUndefined()
    expect(aroundTheWorldClosingTitle("Goodbye", false)).toBe("Goodbye")
  })

  it("sets the plain question card for this version only", () => {
    const card = createElement(TadazzQuestionTransition, { label: "QUESTION 3" })
    expect(render(card)).toContain("data-world-transition")
    expect(render(card)).toContain("Question 3")
    expect(render(card, previous)).not.toContain("data-world-transition")
  })
})
