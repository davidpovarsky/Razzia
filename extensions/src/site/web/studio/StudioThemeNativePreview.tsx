import { useCallback, useEffect, useMemo, useState } from "react"
import { useTranslation } from "react-i18next"
import { useReducedMotion } from "motion/react"
import { ApplicationPreviewStage } from "../../../presentation/show-library-preview/application-preview-stage"
import { previewSampleSceneData } from "../../../presentation/show-library-preview/preview-sample-scene-data"
import { ThemeSandboxHost } from "../../../presentation/package-runtime/ThemeSandboxHost"
import type { ApplicationPreviewFrame } from "../../../core/show-library/application-preview-schema"
import type { RuntimeSnapshot } from "../../../core/packages/protocol"
import {
  resolveShowTheme,
  type ShowThemeDefinition,
  type ShowThemeRegistry,
} from "../../../core"
import { showThemeStyle } from "../../../presentation/show-themes/context"
import { packageJson } from "@razzia/web/features/manager/components/packages/package-api"
import { themeCatalogText } from "@razzia/web/features/quizz/components/studio/theme-catalog-copy"
import { SiteButton } from "../shared/SiteButton"
import {
  themePreviewModel,
  type ThemePreviewPhase,
} from "./studio-theme-preview-model"

export interface StudioThemeNativePreviewProps {
  definition: ShowThemeDefinition
  registry: ShowThemeRegistry
  name: string
  phase: ThemePreviewPhase
  thumbnail?: boolean
  playing?: boolean
}

function usePreviewElapsed(playing: boolean) {
  const [elapsed, setElapsed] = useState(0)

  useEffect(() => {
    if (!playing) {
      return
    }

    let previous = performance.now()
    const interval = window.setInterval(() => {
      const now = performance.now()
      const delta = now - previous
      previous = now
      setElapsed((value) => Math.min(60_000, value + delta))
    }, 100)

    return () => window.clearInterval(interval)
  }, [playing])

  return elapsed
}

function previewLocale(language: string): ApplicationPreviewFrame["locale"] {
  const [locale] = language.split("-")

  return (
    ["en", "fr", "de", "es", "it", "ja", "tr", "vi", "he"].includes(locale)
      ? locale
      : "en"
  ) as ApplicationPreviewFrame["locale"]
}

/** The existing first-party renderer and package sandbox, with no game write or room transport. */
export function StudioThemeNativePreview(props: StudioThemeNativePreviewProps) {
  return props.definition.kind === "sandboxed-react" ? (
    <InstalledRuntimePreview {...props} />
  ) : (
    <NativeDefinitionPreview {...props} />
  )
}

function NativeDefinitionPreview({
  definition,
  registry,
  name,
  phase,
  thumbnail = false,
  playing = false,
}: StudioThemeNativePreviewProps) {
  const { i18n, t } = useTranslation()
  const preference = useReducedMotion()
  const [failed, setFailed] = useState(false)
  const [revision, setRevision] = useState(0)
  const [ready, setReady] = useState(false)
  const committed = useCallback(() => setReady(true), [])
  const unavailable = useCallback(() => setFailed(true), [])
  const running = playing && !thumbnail && ready && !failed
  const elapsed = usePreviewElapsed(running)
  const locale = previewLocale(i18n.language)
  const role = definition.capabilities.roles.includes("spectator")
    ? "spectator"
    : (definition.capabilities.roles[0] ?? "spectator")
  const model = useMemo(
    () =>
      themePreviewModel(
        definition,
        name,
        themeCatalogText(locale, "sampleQuestion"),
      ),
    [definition, name, locale],
  )
  const sample = useMemo(() => model.forPhase(phase), [model, phase])
  const sceneData = useMemo(() => {
    if (phase === "winner") {
      return previewSampleSceneData("closing", undefined, {
        locale,
        celebration: "winner",
      })
    }

    if (phase === "leaderboard") {
      return previewSampleSceneData("leaderboard", undefined, { locale })
    }

    return undefined
  }, [phase, locale])
  const frame = useMemo<ApplicationPreviewFrame>(
    () => ({
      show: sample.show,
      chapterIndex: sample.chapterIndex,
      clock: {
        epoch: revision,
        sequence: Math.floor(elapsed / 100) + 1,
        elapsedMs: elapsed,
        deadlineMs: null,
        paused: !running,
      },
      role,
      locale,
      reducedMotion: thumbnail || Boolean(preference),
      soundEnabled: false,
      mediaRevealed: true,
      appearanceRevision: 0,
    }),
    [sample, locale, role, revision, elapsed, running, thumbnail, preference],
  )

  useEffect(() => {
    if (ready || failed) {
      return
    }

    const timeout = window.setTimeout(() => setFailed(true), 15_000)

    return () => window.clearTimeout(timeout)
  }, [ready, failed, revision])

  return (
    <div
      className="studio-theme-native-surface"
      data-theme-native-preview={definition.id}
      data-theme-preview-version={definition.version}
      data-theme-preview-source={sample.source}
      data-native-layout-host={thumbnail ? "fixed" : undefined}
      aria-busy={!ready && !failed}
      onErrorCapture={(event) => {
        if (event.target instanceof HTMLImageElement) {
          setFailed(true)
        }
      }}
    >
      {failed ? (
        <div className="studio-theme-preview-status" role="alert">
          <p>{t("extensions:themes.previewUnavailable")}</p>
          <SiteButton
            className="btn ghost"
            onClick={() => {
              setReady(false)
              setFailed(false)
              setRevision((value) => value + 1)
            }}
          >
            {t("extensions:conflict.reload")}
          </SiteButton>
        </div>
      ) : (
        <>
          {!ready && (
            <p className="studio-theme-preview-status" role="status">
              {t("common:loading")}
            </p>
          )}
          <div
            className="studio-theme-native-stage"
            inert={thumbnail || undefined}
            aria-hidden={thumbnail || undefined}
          >
            <ApplicationPreviewStage
              key={`${phase}:${revision}`}
              frame={frame}
              themeRegistry={registry}
              activeSceneData={sceneData}
              onCommitted={committed}
              onUnavailable={unavailable}
            />
          </div>
        </>
      )}
    </div>
  )
}

function InstalledRuntimePreview({
  definition,
  registry,
  name,
  phase,
  thumbnail = false,
  playing = false,
}: StudioThemeNativePreviewProps) {
  const { i18n, t } = useTranslation()
  const preference = useReducedMotion()
  const [revision, setRevision] = useState(0)
  const key = `${definition.id}@${definition.version}:${definition.runtime?.sourceDigest}:${revision}`
  const [result, setResult] = useState<{
    key: string
    url?: string
    failed?: boolean
  } | null>(null)
  const [startedAt] = useState(() => Date.now())
  const [readyKey, setReadyKey] = useState("")
  const active = result?.key === key ? result : null
  const running = playing && !thumbnail && readyKey === key && !active?.failed
  const elapsed = usePreviewElapsed(running)
  const locale = previewLocale(i18n.language)
  const role = definition.capabilities.roles.includes("spectator")
    ? "spectator"
    : (definition.capabilities.roles[0] ?? "spectator")
  const theme = useMemo(
    () =>
      resolveShowTheme({
        selection: {
          id: definition.id,
          version: definition.version,
          overrides: {},
        },
        registry,
        role,
      }),
    [definition, registry, role],
  )
  // Closing stays roster-free when an older SDK strips presentation metadata.
  const sceneData = useMemo(
    () =>
      previewSampleSceneData(
        phase === "leaderboard" ? "leaderboard" : "closing",
        undefined,
        {
          locale,
          celebration:
            phase === "winner" || phase === "closing" ? phase : undefined,
        },
      ),
    [phase, locale],
  )
  const leaders = useMemo(
    () =>
      (sceneData?.leaderboard?.entries ?? []).map(
        (
          entry: {
            displayName: string
            points: number
            rank?: number | null
          },
          index,
        ) => ({
          label: entry.displayName,
          score: entry.points,
          rank: entry.rank ?? index + 1,
        }),
      ),
    [sceneData],
  )

  useEffect(() => {
    const controller = new AbortController()
    const source = definition.runtime?.sourceDigest

    if (!source) {
      setResult({ key, failed: true })

      return () => controller.abort()
    }

    void packageJson<{ url: string }>(
      `/runtime/${encodeURIComponent(source)}/${encodeURIComponent(definition.id)}`,
      { signal: controller.signal },
    )
      .then(({ url }) => {
        if (!controller.signal.aborted) {
          setResult({ key, url })
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setResult({ key, failed: true })
        }
      })

    return () => controller.abort()
  }, [key, definition.id, definition.runtime?.sourceDigest])

  const questionPhase = phase === "question" ? "answerCards" : phase
  const runtimePhase: RuntimeSnapshot["phase"] =
    questionPhase === "winner" ? "closing" : questionPhase
  const snapshot: RuntimeSnapshot = {
    roomId: "studio-theme-preview",
    questionId: "theme-preview-question",
    epoch: revision,
    sequence: Math.floor(elapsed / 100) + 1,
    role,
    phase: runtimePhase,
    locale,
    reducedMotion: thumbnail || Boolean(preference),
    title: name,
    ...(phase === "winner" ? { cardKind: "finale" } : {}),
    ...(phase === "closing"
      ? {
          cardKind: "closing",
          cardTitle: name,
          scene: { subtitle: t("extensions:tadazzShow.finaleNoWinner") },
        }
      : {}),
    question: themeCatalogText(locale, "sampleQuestion"),
    questionNumber: 1,
    questionCount: 1,
    answers: ["A", "B", "C", "D"].map((label, index) => ({
      id: String(index),
      label,
      ...(phase === "results"
        ? { percent: [45, 30, 15, 10][index], correct: index === 1 }
        : {}),
    })),
    leaders,
    finalLeaderboard: phase === "winner",
    personalResult: null,
    phaseElapsedMs: elapsed,
    serverTime: startedAt + elapsed,
    deadline: null,
    remainingMs: Math.max(0, 20_000 - elapsed),
    paused: !running,
    canAnswer: false,
    labels: {
      submit: t("game:confirm"),
      waiting: t("extensions:themes.preview"),
      results: themeCatalogText(locale, "results"),
    },
  }
  const failure = (
    <div className="studio-theme-preview-status" role="alert">
      <p>{t("extensions:themes.previewUnavailable")}</p>
      <SiteButton
        className="btn ghost"
        onClick={() => setRevision((value) => value + 1)}
      >
        {t("extensions:conflict.reload")}
      </SiteButton>
    </div>
  )

  return (
    <div
      className="studio-theme-native-surface"
      style={showThemeStyle(theme)}
      data-theme-native-preview={definition.id}
      data-theme-preview-version={definition.version}
      data-theme-preview-source="installed-runtime"
      aria-busy={!active || (readyKey !== key && !active.failed)}
    >
      {!active && (
        <p className="studio-theme-preview-status" role="status">
          {t("common:loading")}
        </p>
      )}
      {active && (active.failed || !active.url) && failure}
      {active && !active.failed && active.url ? (
        <div
          className="studio-theme-native-stage"
          inert={thumbnail || undefined}
          aria-hidden={thumbnail || undefined}
        >
          <ThemeSandboxHost
            key={key}
            url={active.url}
            snapshot={snapshot}
            fallback={failure}
            onAnswer={() => undefined}
            onReady={() => setReadyKey(key)}
            onFallback={() => setResult({ key, failed: true })}
            title={name}
          />
        </div>
      ) : null}
    </div>
  )
}
