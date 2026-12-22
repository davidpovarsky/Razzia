import { createHash } from "node:crypto"
import { readFileSync } from "node:fs"
import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it } from "vitest"
import {
  authoredShowToNativeBundleDraft,
  nativeBundleToAuthoredShow,
} from "../../core/show-authoring-convert"
import {
  celebrationGame,
  celebrationShow,
} from "../../core/show-library/celebration-games"
import { TimelineRunner } from "../../gameplay/timeline-runner"
import { compileFullShowPreviewTimeline } from "../../core/show-library/full-show-preview-timeline"
import { collectQuizMediaReferences } from "../../core/card-media-references"
import { showThemeRegistry } from "../../core/show-themes/registry"
import { resolveShowTheme } from "../../core/show-themes/resolve"
import assets from "../../core/show-themes/through-the-years-assets.json" with { type: "json" }
import { throughTheYearsClip } from "../../core/show-themes/through-the-years"
import { ShowThemeScope } from "../show-themes/context"
import { TadazzSceneTitleScreen } from "../tadazz-show/native-scene-screens"
import { planTransition } from "../tadazz-show/show-director"
import { ScoredWinnerStage } from "../tadazz-show/WinnerCelebration"

const authored = celebrationShow(celebrationGame("through-the-years")!)
const selection = authored.defaults.showTheme

describe("Through the Years native celebration", () => {
  it("binds the supplied media bytes and retains the approved cover and legacy definition", () => {
    const definition = showThemeRegistry.get(selection.id, selection.version)!
    const previous = showThemeRegistry.get(selection.id, "1.0.0")!
    expect(
      definition.assets.find(({ id }) => id === definition.posterAssetId)?.url,
    ).toContain("/1.1.0/poster.webp")
    expect(previous.assets.some(({ url }) => url.includes("/1.2.0/"))).toBe(
      false,
    )
    expect(definition.slots.lobby.variants[0].backgroundAssetId).toBe(
      "through-the-years.anniversary.lobby-delta",
    )
    expect(assets.filter(({ kind }) => kind === "video")).toHaveLength(4)
    for (const asset of assets) {
      const data = readFileSync(
        new URL(`../../../../packages/web/public${asset.url}`, import.meta.url),
      )
      expect(definition.assets.find(({ id }) => id === asset.id)).toMatchObject(
        asset,
      )
      expect(data.byteLength).toBe(asset.bytes)
      expect(createHash("sha256").update(data).digest("hex")).toBe(asset.sha256)
    }
  })

  it("preserves the authored round and tribute across native installation, edits and export", () => {
    const show = {
      ...authored,
      cards: authored.cards.map((card) =>
        card.key === "round-1"
          ? { ...card, title: "סיפור המשפחה", description: "פרק ראשון" }
          : card,
      ),
    }
    const converted = authoredShowToNativeBundleDraft(show)
    const native = converted.bundleDraft!
    expect(native).toBeDefined()
    const scenes = native.extras.scenes
    const edited = Object.values(scenes).find(
      (scene) => scene.title === "סיפור המשפחה",
    )!
    expect(throughTheYearsClip(selection, edited)).toBe("round")
    expect(nativeBundleToAuthoredShow(native).cards).toContainEqual(
      expect.objectContaining({
        kind: "transition",
        title: "סיפור המשפחה",
        throughTheYears: "round",
      }),
    )
    const clips = native.extras.timeline.flatMap((item) =>
      item.kind === "question"
        ? []
        : (throughTheYearsClip(selection, scenes[item.sceneId]) ?? []),
    )
    expect(clips).toEqual([
      "opening",
      "round",
      "round",
      "round",
      "round",
      "results",
      "tribute",
    ])
    expect(native.extras.timeline.at(-1)?.kind).toBe("transition")
    expect(native.extras.questionIds).toHaveLength(20)
    expect(
      planTransition(
        null,
        {
          kind: "scene",
          key: edited.id,
          scene: edited,
        },
        { mode: "idle", questionKey: null, theme: selection },
      ),
    ).toEqual([{ op: "custom" }])
  })

  it("skips only declared empty steps, keeps a photo tribute and binds its uploaded source", () => {
    const photo = "/media/tribute.jpg"
    const show = {
      ...authored,
      cards: authored.cards.map((card) => {
        if (card.kind !== "transition") return card
        if (card.key === "round-1") return { ...card, title: "" }
        if (card.key === "tribute") {
          return {
            ...card,
            title: "",
            description: "",
            throughTheYearsPhoto: photo,
          }
        }
        return card
      }),
    }
    const chapters = compileFullShowPreviewTimeline(show)
    expect(chapters.some((chapter) => chapter.authoredKey === "round-1")).toBe(
      false,
    )
    expect(chapters.some((chapter) => chapter.authoredKey === "tribute")).toBe(
      true,
    )
    const native = authoredShowToNativeBundleDraft(show).bundleDraft!
    expect(
      collectQuizMediaReferences({ id: "fixture", ...native }),
    ).toContainEqual(expect.objectContaining({ url: photo }))
    const round = Object.values(native.extras.scenes).find(
      (scene) =>
        scene.kind === "transition" &&
        scene.throughTheYears === "round" &&
        scene.title === "",
    )!
    const runner = new TimelineRunner(
      native.extras.timeline,
      native.extras.scenes,
    )
    const yielded = []
    for (let index = 0; index < runner.length; index += 1) {
      yielded.push(runner.currentScene?.id)
      if (runner.advance().done) break
    }
    expect(yielded).not.toContain(round.id)
    const tribute = Object.values(native.extras.scenes).find(
      (scene) =>
        scene.kind === "transition" && scene.throughTheYears === "tribute",
    )!
    expect(throughTheYearsClip(selection, tribute)).toBe("tribute")
    expect(yielded).toContain(tribute.id)
    expect(nativeBundleToAuthoredShow(native).cards).toContainEqual(
      expect.objectContaining({
        throughTheYears: "tribute",
        throughTheYearsPhoto: photo,
      }),
    )
    const resolved = resolveShowTheme({ selection, role: "spectator" })
    const markup = renderToStaticMarkup(
      createElement(
        ShowThemeScope,
        { theme: resolved },
        createElement(TadazzSceneTitleScreen, {
          scene: tribute,
          elapsedMs: 4300,
          reducedMotion: true,
        }),
      ),
    )
    expect(markup).toContain('class="through-years-photo"')
    expect(markup).toContain(photo)
    expect(markup).toContain("/motion/tribute-end.jpg")
  })

  it("renders legacy rounds after UUID conversion and preserves authored backgrounds", () => {
    const scene = {
      kind: "transition",
      id: crypto.randomUUID(),
      title: "Look How We’ve Grown",
      description: "From one household to generations of memories.",
    }
    expect(throughTheYearsClip(selection, scene)).toBe("round")
    expect(
      throughTheYearsClip({ ...selection, version: "1.0.0" }, scene),
    ).toBeUndefined()
    expect(
      throughTheYearsClip(selection, { ...scene, title: "" }),
    ).toBeUndefined()
    expect(
      throughTheYearsClip(selection, {
        ...scene,
        background: { url: "/owner.jpg" },
      }),
    ).toBeUndefined()
    expect(
      throughTheYearsClip(selection, {
        kind: "transition",
        id: "tribute",
        title: " ",
        description: "",
      }),
    ).toBeUndefined()
  })

  it("retains the opening cover when held and uses live bilingual copy with motion posters", () => {
    const resolved = resolveShowTheme({ selection, role: "spectator" })
    const render = (props: Parameters<typeof TadazzSceneTitleScreen>[0]) =>
      renderToStaticMarkup(
        createElement(
          ShowThemeScope,
          { theme: resolved },
          createElement(TadazzSceneTitleScreen, props),
        ),
      )
    const opening = { kind: "opening", title: "לאורך השנים" }
    expect(render({ scene: opening, paused: true, elapsedMs: 0 })).toContain(
      "/1.1.0/opening.webp",
    )
    expect(render({ scene: opening, reducedMotion: true })).toContain(
      "/motion/opening.jpg",
    )
    const settled = render({
      scene: {
        kind: "transition",
        id: "tribute",
        title: "מזל טוב",
        description: "משפחת כהן",
      },
      elapsedMs: 4500,
      reducedMotion: true,
    })
    expect(settled).toContain("/motion/tribute-end.jpg")
    expect(settled).toContain("מזל טוב")
    expect(settled).toContain("משפחת כהן")
    expect(settled).not.toContain("<video")
    const finish = renderToStaticMarkup(
      createElement(
        ShowThemeScope,
        { theme: resolved },
        createElement(ScoredWinnerStage, {
          names: [],
          title: "Thank you for playing",
        }),
      ),
    )
    expect(finish).toContain("/motion/winner.jpg")
    expect(finish).toContain("Thank you for playing")
    expect(finish).not.toContain('data-testid="tadazz-winner-name"')
  })
})
