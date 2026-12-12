// Adapted from the retained PP/Big12/home-cover native fixtures (2026-12-10).
// These are the real renderer/factory/director components with synthetic content.
import "@fontsource-variable/rubik/wght.css"
import "@qa/source/packages/web/src/index.css"
import { createRef, type ReactNode } from "react"
import { createRoot } from "react-dom/client"
import { flushSync } from "react-dom"
import { I18nextProvider } from "react-i18next"
import i18n from "@qa/source/packages/web/src/i18n"
import { ShowThemeScope } from "@qa/source/extensions/src/presentation/show-themes/context"
import {
  resolveShowTheme,
  resolveThemeBackdrop,
  type ResolvedShowTheme,
} from "@qa/source/extensions/src/core/show-themes/resolve"
import { resolveTadazzStageBackground } from "@qa/source/extensions/src/core/tadazz-appearance"
import { themeSlotForSceneKind } from "@qa/source/extensions/src/presentation/show-themes/scene"
import {
  celebrationGame,
  celebrationShow,
} from "@qa/source/extensions/src/core/show-library/celebration-games"
import {
  celebrationGame as legacyGame,
  celebrationShow as legacyShow,
} from "@qa/legacy-factory"
import type {
  AuthoredAnswer,
  AuthoredCard,
} from "@qa/source/extensions/src/core/show-authoring-schema"
import type {
  SceneConfig,
  TimelineItem,
} from "@qa/source/extensions/src/core/studio-timeline-schema"
import type { ShowThemeSlotId } from "@qa/source/extensions/src/core/show-themes/selection"
import type {
  SceneDescriptor,
  ShowScene,
} from "@qa/source/extensions/src/presentation/tadazz-show/presentation-scene"
import { authoredShowToNativeBundleDraft } from "@qa/source/extensions/src/core/show-authoring-convert"
import type { TadazzStageHandle } from "@qa/source/extensions/src/presentation/tadazz-show/TadazzStage"
import { TadazzV4StageAdapter } from "@qa/source/extensions/src/presentation/tadazz-show/TadazzV4StageAdapter"
import {
  planTransition,
  runSteps,
  type StageStep,
} from "@qa/source/extensions/src/presentation/tadazz-show/show-director"
import { TadazzV4Stage } from "@qa/source/extensions/src/presentation/tadazz-v4/TadazzV4Stage"
import type {
  TadazzV4Cue,
  TadazzV4Data,
  TadazzV4Scene,
  TadazzV4StageHandle,
} from "@qa/source/extensions/src/presentation/tadazz-v4/types"
import { ReferenceCanvas } from "@qa/source/extensions/src/site/web/shared/ReferenceCanvas"
import { CatalogueGameDemo } from "@qa/source/extensions/src/site/web/marketing/CatalogueGameDemo"
import {
  Cover,
  catalogue,
} from "@qa/source/extensions/src/site/web/marketing/Catalogue"
import marketing from "@qa/source/extensions/site-assets/marketing.css?inline"
import { corrections } from "@qa/source/extensions/src/site/themes/corrections"
import { sitePlatformStyle } from "@qa/source/extensions/src/site/themes/platform"
import catalogueCss from "@qa/source/extensions/src/site/web/marketing/catalogue.css?inline"
import marketingLayout from "@qa/source/extensions/src/site/web/marketing/marketing-layout.css?inline"
import "@qa/source/extensions/src/presentation/tadazz-show/tadazz-show-adaptations.css"

interface NativeRecoveryLoadConfig {
  [key: string]: unknown
  family?: string | null
  scene?: string | null
  locale?: string | null
  surface?: { width: number; height: number } | null
  reduced?: boolean | null
  authoredGeometry?: unknown
}

type FullShowStepScene = Extract<
  StageStep,
  { op: "showFullShowScene" }
>["scene"]

type NativeRecoveryStepView = Pick<StageStep, "op"> & {
  scene?: FullShowStepScene
}

interface NativeRecoveryPlanRow {
  op: StageStep["op"]
  scene: FullShowStepScene | null
}

interface NativeRecoveryRoute {
  [key: string]: unknown
  kind?: string
  family?: string
  locale?: string
  physicalDevice?: boolean
  scene?: NativeRecoveryLoadConfig["scene"]
  nativeScene?: TadazzV4Scene
  slot?: ShowThemeSlotId
  data?: TadazzV4Data
  synthetic?: boolean
  authoredImageQuestionKey?: string | null
  authoredCardKey?: AuthoredCard["key"]
  authoredCardKind?: AuthoredCard["kind"]
  authoredTitle?: string | null
  nativeKind?: SceneConfig["kind"]
  nativePreset?: string | null
  legacyFactory?: boolean
  syntheticHebrewEdit?: boolean
  plan?: NativeRecoveryPlanRow[]
}

const el = document.getElementById("root")

if (el === null) {
  throw new Error("Native recovery root element is missing")
}

const root = createRoot(el)
const frame = () =>
  new Promise<void>((resolve) => {
    requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
  })
let adapter = createRef<TadazzStageHandle>(),
  direct = createRef<TadazzV4StageHandle>(),
  serial = 0,
  generation = 0
let current: NativeRecoveryLoadConfig = {},
  route: NativeRecoveryRoute = {},
  errors: string[] = [],
  cues: TadazzV4Cue[] = [],
  complete: Array<TadazzV4Scene | boolean> = []
function scope(theme: ResolvedShowTheme, child: ReactNode) {
  return (
    <I18nextProvider i18n={i18n}>
      <ShowThemeScope theme={theme}>{child}</ShowThemeScope>
    </I18nextProvider>
  )
}
function stop() {
  generation += 1
  adapter.current?.finishAnimations()
  direct.current?.stop()
}
function backdropData(backdrop: ReturnType<typeof resolveThemeBackdrop>) {
  return {
    backgroundUrl: backdrop.url,
    backgroundFit: backdrop.fit,
    backgroundPosition: backdrop.position,
    backgroundOverlayOpacity: backdrop.overlayOpacity,
    backgroundTreatment: backdrop.treatment,
    backgroundFill: backdrop.fill,
  }
}
function translatedCard(
  card: AuthoredCard,
  locale: NativeRecoveryLoadConfig["locale"],
  scene: NativeRecoveryLoadConfig["scene"],
) {
  if (
    locale !== "he" ||
    (scene === "instructions" && card.kind === "animation")
  ) {
    return card
  }

  if (scene === "closing") {
    return { ...card, title: "תודה שחגגתם איתנו — הרגעים הטובים עוד לפנינו!" }
  }

  return {
    ...card,
    title: "איך משחקים ביחד?",
    description:
      "קוראים את השאלה שעל המסך, בוחרים את מספר התשובה בטלפון וצוברים נקודות על תשובות נכונות. סקרי הדעות הם בשביל הכיף.",
  }
}
Object.assign(window, {
  recoveryQA: {
    async load(config: NativeRecoveryLoadConfig) {
      stop()
      current = config
      serial += 1
      errors = []
      cues = []
      complete = []
      route = {}
      await i18n.changeLanguage(config.locale ?? "en")
      document.documentElement.lang = config.locale ?? "en"
      document.documentElement.dir = i18n.dir()
      el.style.position = "relative"
      el.style.width = config.surface ? `${config.surface.width}px` : "100vw"
      const heightStyle = el.style

      if (config.surface) {
        heightStyle.height = `${config.surface.height}px`
      } else if (config.scene === "preview" || config.scene === "covers") {
        heightStyle.height = "auto"
      } else {
        heightStyle.height = "100vh"
      }

      const family = config.family ?? "perfect-pair"

      if (config.scene === "preview" || config.scene === "covers") {
        route = {
          kind: "native-public-preview",
          family,
          locale: i18n.language,
          physicalDevice: false,
        }
        flushSync(() =>
          root.render(
            <I18nextProvider i18n={i18n}>
              <ReferenceCanvas variant="marketing" styles={marketing}>
                <style>{corrections}</style>
                <style>{sitePlatformStyle}</style>
                <style>{catalogueCss}</style>
                <style>{marketingLayout}</style>
                {config.scene === "preview" ? (
                  <CatalogueGameDemo
                    key={serial}
                    catalogueId={family}
                    onClose={() => undefined}
                  />
                ) : (
                  <div className="catalogue-grid">
                    {catalogue
                      .filter((g) =>
                        ["royal-quiz", "mystery-noir"].includes(g.id),
                      )
                      .map((g) => (
                        <div key={g.id}>
                          <Cover game={g} />
                        </div>
                      ))}
                  </div>
                )}
              </ReferenceCanvas>
            </I18nextProvider>,
          ),
        )
        await frame()
        await frame()

        return route
      }

      const theme = resolveShowTheme({
        selection: {
          id: family,
          version: "1.1.0",
          overrides: config.authoredGeometry
            ? { elements: { title: { offsetX: 15 } } }
            : {},
        },
        role: "spectator",
      })

      if (
        (
          [
            "leaderboard",
            "answers",
            "image-answers",
            "results",
          ] as ReadonlyArray<NativeRecoveryLoadConfig["scene"]>
        ).includes(config.scene)
      ) {
        const slot = ((): "leaderboard" | "resultsReveal" | "voting" => {
          if (config.scene === "leaderboard") {
            return "leaderboard"
          }

          if (config.scene === "results") {
            return "resultsReveal"
          }

          return "voting"
        })()
        const backdrop = resolveThemeBackdrop(theme, slot)
        const he = config.locale === "he"
        const names = he
          ? [
              "משפחת ישראלי והחברים הטובים",
              "השחקנים המנצחים הערב",
              "הצוות של נעמה ואורי",
              "קבוצת הכוכבים",
              "דנה ויונתן",
            ]
          : [
              "The extraordinary celebration team",
              "Alexandra and the whole family",
              "Evening champions together",
              "Friendly neighbourhood stars",
              "Daniel and Morgan",
            ]
        const data: TadazzV4Data =
          config.scene === "leaderboard"
            ? {
                ...backdropData(backdrop),
                title: he ? "רשימת הכוכבים" : "The Star List",
                teamMode: false,
                revealFromRank: config.podium ? 3 : 5,
                teams: config.empty
                  ? []
                  : names.slice(0, config.podium ? 3 : 5).map((name, i) => ({
                      id: `synthetic-${i}`,
                      name,
                      score: [1234567, 987654, 234567, 123456, 98765][i],
                    })),
                labels: { points: he ? "נק׳" : "PTS" },
                showQuestionNumber: false,
              }
            : {
                ...backdropData(backdrop),
                questionKey: "synthetic-long-answer-case",
                question: he
                  ? "איזו מהתשובות מתארת הכי טוב את הרגע המשמח שכולנו זוכרים?"
                  : "Which answer best describes the favourite celebration moment that everyone remembers?",
                number: 12,
                round: 1,
                totalQuestions: 30,
                showQuestionNumber: true,
                answerCount: 4,
                answers: (he
                  ? [
                      "מסיבת ההפתעה עם כל המשפחה והחברים",
                      "הטיול המשותף וההרפתקאות בדרך",
                      "השיר שכולם שרו ביחד על הבמה",
                      "הרגע שבו כולם התחילו לצחוק",
                    ]
                  : [
                      "The surprise party with the whole family",
                      "The journey and the adventures together",
                      "The song everyone sang on the stage",
                      "The moment everybody started laughing",
                    ]
                ).map((title) => ({ title, display: "text" })),
                mode: "quiz",
                solutions: [0],
                seconds: 25,
              }
        let authoredImageQuestion: AuthoredCard | null | undefined = null

        if (config.scene === "image-answers" || config.scene === "results") {
          const createAuthoredShow = celebrationShow
          const authoredGame = celebrationGame(family)

          if (authoredGame === undefined) {
            throw new TypeError("Native recovery celebration game is missing")
          }

          const authored = createAuthoredShow(authoredGame)
          authoredImageQuestion = authored.cards.find(
            (c) =>
              (c.kind === "quiz" || c.kind === "survey") &&
              c.answers.some((a) => a.imageUrl && a.display === "both"),
          )

          if (
            !authoredImageQuestion ||
            (authoredImageQuestion.kind !== "quiz" &&
              authoredImageQuestion.kind !== "survey")
          ) {
            throw new Error(
              "No actual authored image+caption question available",
            )
          }

          Object.assign(data, {
            question: authoredImageQuestion.question,
            questionKey: authoredImageQuestion.key,
            answerCount: authoredImageQuestion.answers.length,
            answers: authoredImageQuestion.answers.map((a: AuthoredAnswer) => ({
              title: a.text,
              display: a.display,
              imageUrl: a.imageUrl,
              alt: a.alt,
            })),
            mode: authoredImageQuestion.kind,
            solutions: ((correctAnswers: number[] | undefined) => {
              if (correctAnswers === undefined) {
                throw new TypeError(
                  "Native recovery authored image question correctAnswers is missing",
                )
              }

              return correctAnswers.map((n: number) => n - 1)
            })(authoredImageQuestion.correctAnswers),
          })

          if (config.scene === "results") {
            Object.assign(data, {
              counts: [49, 30, 16, 5],
              percentages: [49, 30, 16, 5],
              winnerIndices: [0],
              selectedIndex: 0,
              showPercentages: true,
            })
          }
        }

        direct = createRef<TadazzV4StageHandle>()
        adapter = createRef<TadazzStageHandle>()
        route = {
          kind: "actual-TadazzV4Stage",
          scene: config.scene,
          nativeScene: ((): TadazzV4Scene => {
            if (config.scene === "leaderboard") {
              return "leaderboard"
            }

            if (config.scene === "results") {
              return "survey-results"
            }

            return "picture-answers"
          })(),
          family,
          slot,
          data,
          synthetic: true,
          authoredImageQuestionKey: authoredImageQuestion?.key ?? null,
        }
        flushSync(() =>
          root.render(
            scope(
              theme,
              <TadazzV4Stage
                key={serial}
                ref={direct}
                direction={i18n.dir()}
                themeSlot={slot}
                initialScene={route.nativeScene}
                initialData={data}
                reducedMotion={config.reduced ?? true}
                onCue={(cue) => cues.push(cue)}
                onComplete={(scene) => complete.push(scene)}
              />,
            ),
          ),
        )
        await frame()

        return route
      }

      const game = (config.scene === "legacy" ? legacyGame : celebrationGame)(
        family,
      )

      if (!game) {
        throw new Error(`Actual native factory game absent: ${family}`)
      }

      const authored = (
        config.scene === "legacy" ? legacyShow : celebrationShow
      )(game)
      const key = ((): "closing" | "celebration-finale" | "how-to-play" => {
        if (config.scene === "closing") {
          return "closing"
        }

        if (config.scene === "grand-finale") {
          return "celebration-finale"
        }

        return "how-to-play"
      })()
      const index = authored.cards.findIndex((card) => card.key === key)

      if (index < 0) {
        throw new Error(`Native authored card absent: ${key}`)
      }

      authored.cards[index] = translatedCard(
        authored.cards[index],
        config.locale,
        config.scene,
      )
      const card: AuthoredCard & Pick<SceneDescriptor, "title"> =
        authored.cards[index]
      const converted = authoredShowToNativeBundleDraft(
        authored,
        "cc4f1351-fdc3-4c77-b23f-4a12c349412a",
      )

      if (!converted.ok || !converted.bundleDraft) {
        throw new Error("Actual authoring conversion failed")
      }

      const bundle = converted.bundleDraft,
        item = (
          bundle.extras.timeline as ReadonlyArray<TimelineItem | undefined>
        )[index]

      if (!item || item.kind === "question") {
        throw new Error("Expected native scene timeline item")
      }

      const scene: SceneConfig & Pick<SceneDescriptor, "preset"> =
        bundle.extras.scenes[item.sceneId]
      const slot = themeSlotForSceneKind(scene.kind)
      const authoredBackground = resolveTadazzStageBackground({
        settings: bundle.extras.defaults.tadazzBackground,
        cardBackground: scene.background,
        reducedMotion: config.reduced ?? true,
      })
      const backdrop = resolveThemeBackdrop(theme, slot, authoredBackground)
      adapter = createRef<TadazzStageHandle>()
      direct = createRef<TadazzV4StageHandle>()
      route = {
        kind: "actual-factory-converter-director-adapter",
        family,
        authoredCardKey: card.key,
        authoredCardKind: card.kind,
        authoredTitle: card.title ?? null,
        nativeKind: scene.kind,
        nativePreset: scene.preset ?? null,
        slot,
        legacyFactory: config.scene === "legacy",
        syntheticHebrewEdit:
          config.locale === "he" && card.kind !== "animation",
      }
      flushSync(() =>
        root.render(
          scope(
            theme,
            <TadazzV4StageAdapter
              key={serial}
              ref={adapter}
              direction={i18n.dir()}
              themeSlot={slot}
              backdropUrl={backdrop.url}
              backdropFit={backdrop.fit}
              backdropPosition={backdrop.position}
              backdropOverlayOpacity={backdrop.overlayOpacity}
              backdropTreatment={backdrop.treatment}
              backdropFill={backdrop.fill}
              reducedMotion={config.reduced ?? true}
              onCue={(cue) => cues.push(cue)}
            />,
          ),
        ),
      )
      await frame()
      const nativeScene: Extract<ShowScene, { kind: "scene" }> = {
        kind: "scene",
        key: scene.id,
        scene,
        elapsedMs: 0,
        paused: false,
      }
      const handle = adapter.current
      generation += 1
      const ownGeneration = generation

      if (handle === null) {
        throw new TypeError("Native recovery stage adapter handle is missing")
      }

      const plan = planTransition(null, nativeScene, {
        questionKey: handle.questionKey,
        mode: handle.mode,
      })
      route.plan = plan.map((step: NativeRecoveryStepView) => ({
        op: step.op,
        scene: step.scene ?? null,
      }))
      void runSteps(handle, plan, () => ownGeneration === generation)
        .then((value) => complete.push(value))
        .catch((error: unknown) => errors.push(String(error)))
      await frame()
      await frame()

      return route
    },
    finish() {
      adapter.current?.finishAnimations()
      direct.current?.skipToEnd()
    },
    pause() {
      adapter.current?.pauseAnimations?.()
      direct.current?.pause()
    },
    resume() {
      adapter.current?.resumeAnimations?.()
      direct.current?.resume()
    },
    replay() {
      return direct.current?.replay()
    },
    sample() {
      return {
        route,
        current,
        errors: [...errors],
        cues: [...cues],
        complete: [...complete],
        mode: adapter.current?.mode ?? null,
      }
    },
    async unmount() {
      stop()
      flushSync(() => root.render(null))
      await frame()
    },
  },
})
