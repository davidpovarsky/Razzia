// oxlint-disable typescript/no-dynamic-delete -- Sparse authored override maps remove the selected inherited key rather than saving an undefined override.
import NativeButton from "@razzia/web/components/Button"
import {
  resolveShowTheme,
  type CardAudioCueOverride,
  type CardAudioOverrides,
  type QuestionAudioCueKey,
  type SceneAudio,
  type SoundEffectId,
  type SoundtrackSlotId,
} from "@razzia/extensions/core"
import {
  resolveGameAudioEffect,
  AudioCuePlayer,
} from "@razzia/extensions/presentation"
import {
  useActiveStudioTheme,
  useStudioEditor,
} from "@razzia/web/features/quizz/components/studio/studio-editor-context"
import {
  cardEffectGroups,
  editTimerSound,
  timerSoundMode,
  timerSoundSummary,
  timerSoundTracks,
  visibleSoundEffectIds,
  clearCurrentThemeSound,
  inheritedCardMusic,
  sceneMusicSlot,
  sceneSoundEvents,
  soundRecordingName,
} from "@razzia/web/features/quizz/components/studio/sound-pack-editor-model"
import { StudioSelect } from "@razzia/web/features/quizz/components/studio/studio-select"
import { useInstalledThemeCatalog } from "@razzia/web/features/quizz/components/studio/installed-theme-catalog"
import type { UploadedMedia } from "@razzia/common/types/game"
import MediaLibrary from "@razzia/web/features/quizz/components/QuestionEditor/MediaLibrary"
import { useQuizzEditor } from "@razzia/web/features/quizz/contexts/quizz-editor-context"
import { mediaListQuery } from "@razzia/web/features/quizz/queries"
import { useQuery } from "@tanstack/react-query"
import {
  ChevronDown,
  Music,
  Play,
  Sparkles,
  Square,
  Volume2,
} from "lucide-react"
import { useCallback, useEffect, useState } from "react"
import { useTranslation } from "react-i18next"

interface CardAudioConfigProps {
  kind?: "question" | "scene"
  sceneAudio?: SceneAudio
  onSceneAudioChange?: (next: SceneAudio | undefined) => void
}
type Target =
  | { kind: "music"; key: QuestionAudioCueKey | "scene" }
  | { kind: "effect"; key: SoundEffectId }
interface Resolved {
  url?: string
  volume: number
  loop: boolean
  fadeMs?: number
  startOffsetSeconds?: number
}
const QUESTION_SLOTS: Array<{
  key: QuestionAudioCueKey
  slot: SoundtrackSlotId
}> = [
  { key: "showQuestion", slot: "question" },
  { key: "answersMusic", slot: "voting" },
  { key: "revealResults", slot: "results" },
]

function CardAudioPanel({
  kind = "question",
  sceneAudio,
  onSceneAudioChange,
}: CardAudioConfigProps) {
  const { currentQuestionId, extras, setExtras } = useQuizzEditor()
  const { t } = useTranslation()
  const { selectedTimelineItem, selectedKind, scenes, updateSceneConfig } =
    useStudioEditor()
  const activeTheme = useActiveStudioTheme()
  const registry = useInstalledThemeCatalog()
  const sceneId =
    selectedTimelineItem?.kind !== "question"
      ? selectedTimelineItem?.sceneId
      : undefined
  const scene = kind === "scene" && sceneId ? scenes[sceneId] : undefined
  const currentPerQ = currentQuestionId
    ? extras?.perQuestion[currentQuestionId]
    : undefined
  const card = kind === "scene" ? scene : currentPerQ
  const theme = resolveShowTheme({
    selection: activeTheme,
    scope: card?.themeOverrides,
    role: "manager",
    registry,
  })
  const playerTheme = resolveShowTheme({
    selection: activeTheme,
    scope: card?.themeOverrides,
    role: "player",
    registry,
  })
  const cues: CardAudioOverrides = currentPerQ?.audioCues ?? {}
  const source = extras?.audio
  const localEffects = kind === "scene" ? sceneAudio?.effects : cues.effects
  const [expanded, setExpanded] = useState(false)
  const [picking, setPicking] = useState<Target | null>(null)
  const [previewTrack, setPreviewTrack] = useState<{
    key: string
    value: Resolved
    remaining?: Resolved[]
  } | null>(null)
  const playing = previewTrack?.key ?? null
  const [duration, setDuration] = useState<{
    url: string
    seconds: number
  } | null>(null)
  const [failed, setFailed] = useState<string | null>(null)
  const media = useQuery({ ...mediaListQuery(), enabled: expanded })
  const catalog = [
    ...(media.data?.media ?? []),
    ...(extras?.mediaCatalog ?? []),
  ]
  const stopPreview = useCallback(
    () => setPreviewTrack(null),
    [setPreviewTrack],
  )
  // A different pack or edited card revokes a pending preview, including async play().
  useEffect(() => {
    // oxlint-disable-next-line react/set-state-in-effect -- Synchronize the external audio element with its new source.
    stopPreview()
    setFailed(null)
  }, [source, currentPerQ?.audioCues, sceneAudio, stopPreview])

  function preview(key: string, value: Resolved) {
    setFailed(null)
    setPreviewTrack(
      playing === key || !value.url || value.volume === 0
        ? null
        : { key, value },
    )
  }

  function changeScenePlayback(
    patch: Pick<SceneAudio, "fadeMs" | "startOffsetSeconds">,
  ) {
    if (!sceneAudio) {
      return
    }

    const audio = { ...sceneAudio, ...patch }

    if (sceneId && scene) {
      updateSceneConfig(sceneId, { audio })
    } else {
      onSceneAudioChange?.(audio)
    }
  }

  function change(
    target: Target,
    next: CardAudioCueOverride | undefined,
    timerChange?: Parameters<typeof editTimerSound>[2],
  ) {
    stopPreview()

    if (kind === "scene") {
      const existing = sceneAudio
      let effects = { ...existing?.effects }
      let audio: SceneAudio | undefined = undefined

      if (target.kind === "effect") {
        if (target.key === "timer-tick") {
          effects = editTimerSound(
            effects,
            resolveTimerStage,
            timerChange ?? { mode: next?.mode === "mute" ? "mute" : "inherit" },
          )
        } else if (next && next.mode !== "inherit") {
          effects[target.key] = next
        } else {
          delete effects[target.key]
        }

        audio = {
          ...(existing ?? { mode: "inherit", volume: 0.8, loop: false }),
          effects,
        }
      } else {
        audio = {
          ...(next?.mode === "custom"
            ? {
                fadeMs: existing?.fadeMs,
                startOffsetSeconds: existing?.startOffsetSeconds,
              }
            : {}),
          ...(next ?? { mode: "inherit", volume: 0.8 }),
          loop: next?.loop ?? false,
          effects,
        }
      }

      if (!Object.keys(effects).length) {
        delete audio.effects

        if (audio.mode === "inherit") {
          audio = undefined
        }
      }

      if (sceneId && scene) {
        updateSceneConfig(sceneId, {
          audio,
          // Do not erase independent theme effects when changing one engine event.
          ...(target.kind === "music"
            ? {
                themeOverrides: clearCurrentThemeSound(
                  scene.themeOverrides,
                  activeTheme,
                  sceneSoundEvents(scene.kind),
                ),
              }
            : {}),
        })
      } else {
        onSceneAudioChange?.(audio)
      }

      return
    }

    if (!currentQuestionId) {
      return
    }

    setExtras((prev) => {
      if (!prev) {
        return prev
      }

      const item = { ...(prev.perQuestion[currentQuestionId] ?? {}) }
      const nextCues: CardAudioOverrides = { ...item.audioCues }

      if (target.kind === "effect") {
        let effects = { ...nextCues.effects }

        if (target.key === "timer-tick") {
          effects = editTimerSound(
            effects,
            resolveTimerStage,
            timerChange ?? { mode: next?.mode === "mute" ? "mute" : "inherit" },
          )
        } else if (next && next.mode !== "inherit") {
          effects[target.key] = next
        } else {
          delete effects[target.key]
        }

        if (Object.keys(effects).length) {
          nextCues.effects = effects
        } else {
          delete nextCues.effects
        }
      } else if (target.key !== "scene") {
        if (next && next.mode !== "inherit") {
          nextCues[target.key] = next
        } else {
          delete nextCues[target.key]
        }

        item.themeOverrides = clearCurrentThemeSound(
          item.themeOverrides,
          activeTheme,
          [target.key],
        )
      }

      if (Object.keys(nextCues).length) {
        item.audioCues = nextCues
      } else {
        delete item.audioCues
      }

      return {
        ...prev,
        perQuestion: { ...prev.perQuestion, [currentQuestionId]: item },
      }
    })
  }

  function overrideFor(target: Target): CardAudioCueOverride | undefined {
    if (target.kind === "effect") {
      return localEffects?.[target.key]
    }

    return target.key === "scene" ? sceneAudio : cues[target.key]
  }
  function inheritedFor(target: Target): Resolved {
    if (target.kind === "music") {
      const slot =
        target.key === "scene"
          ? sceneMusicSlot(scene)
          : (QUESTION_SLOTS.find((item) => item.key === target.key)?.slot ??
            "question")

      return inheritedCardMusic(slot, source, theme)
    }

    // Player interaction events use the player mix; all other effects use the stage mix.
    const roleTheme =
      target.key.startsWith("personal-") ||
      target.key === "answer-selected" ||
      target.key === "answer-submitted"
        ? playerTheme
        : theme

    return (
      resolveGameAudioEffect({
        name: target.key,
        audio: source,
        theme: roleTheme,
        cardAudioCues:
          kind === "question" ? { ...cues, effects: undefined } : undefined,
      }) ?? { volume: 0, loop: false }
    )
  }
  function effectiveFor(target: Target): Resolved {
    const inherited = inheritedFor(target)
    const local = overrideFor(target)

    if (local?.mode === "mute") {
      return { volume: 0, loop: false }
    }

    if (local?.mode === "custom" && local.url) {
      return {
        url: local.url,
        volume: local.volume,
        loop: target.kind === "effect" ? false : (local.loop ?? false),
        ...(target.key === "scene"
          ? {
              fadeMs: sceneAudio?.fadeMs,
              startOffsetSeconds: sceneAudio?.startOffsetSeconds,
            }
          : {}),
      }
    }

    return inherited
  }
  const resolveTimerStage = (id: SoundEffectId) =>
    effectiveFor({ kind: "effect", key: id })
  function selectAudio(item: UploadedMedia) {
    if (!picking || item.type !== "audio") {
      return
    }

    const previous = effectiveFor(picking)

    if (picking.kind === "effect" && picking.key === "timer-tick") {
      change(picking, undefined, { mode: "recording", url: item.url })
      setPicking(null)

      return
    }

    change(picking, {
      mode: "custom",
      url: item.url,
      volume: previous.volume > 0 ? previous.volume : 0.8,
      loop: picking.kind === "effect" ? false : previous.loop,
    })
    setPicking(null)
  }
  function row(target: Target, label: string) {
    const key = target.kind === "effect" ? `effect-${target.key}` : target.key
    const inherited = inheritedFor(target)
    const local = overrideFor(target)
    const isTimer = target.kind === "effect" && target.key === "timer-tick"
    const mode = isTimer
      ? timerSoundMode(localEffects)
      : (local?.mode ?? "inherit")
    const value = isTimer
      ? timerSoundSummary(resolveTimerStage)
      : effectiveFor(target)
    const noSound = t("extensions:audioPacks.mute")
    const name = (setting: Resolved) =>
      setting.url ? soundRecordingName(setting.url, catalog) : noSound
    const defaultLabel = t("extensions:cardAudio.defaultRecording", {
      name: isTimer ? label : name(inherited),
    })
    const customLabel = (() => {
      if (mode !== "custom") {
        return t("extensions:audioPacks.choose")
      }

      return isTimer ? label : name(value)
    })()

    return (
      <div
        key={key}
        data-testid={`card-audio-slot-${key}`}
        className="flex min-w-0 flex-col gap-1.5"
      >
        <label
          className="text-foreground text-xs font-medium"
          id={`card-audio-label-${key}`}
        >
          {label}
        </label>
        <div className="flex min-w-0 items-center gap-1.5">
          <StudioSelect
            ariaLabel={label}
            dataTestId={`card-audio-mode-${key}`}
            className="min-w-0 flex-1 [&>span]:truncate"
            value={mode}
            onChange={(next) => {
              stopPreview()
              setFailed(null)

              if (next === "inherit") {
                change(target, undefined)
              } else if (next === "mute") {
                change(target, { mode: "mute", volume: 0, loop: false })
              } else {
                setPicking(target)
              }
            }}
            items={[
              { value: "inherit", label: defaultLabel },
              { value: "mute", label: noSound },
              {
                value: "custom",
                label: customLabel,
              },
            ]}
          />
          {mode === "custom" && (
            <NativeButton
              type="button"
              size="sm"
              className="bg-accent text-accent-foreground size-9 shrink-0 p-0"
              data-testid={`card-audio-choose-${key}`}
              aria-label={t("extensions:audioPacks.choose")}
              onClick={() => {
                stopPreview()
                setPicking(target)
              }}
            >
              <Music className="size-4" />
            </NativeButton>
          )}
          <NativeButton
            type="button"
            size="sm"
            className="bg-accent text-accent-foreground size-9 shrink-0 p-0"
            disabled={!value.url || value.volume === 0}
            data-testid={`card-audio-preview-${key}`}
            aria-label={t(
              playing === key
                ? "extensions:audioPacks.stop"
                : "extensions:audioPacks.play",
              { name: name(value) },
            )}
            onClick={() => {
              if (!isTimer) {
                preview(key, value)

                return
              }

              setFailed(null)
              const tracks = timerSoundTracks(resolveTimerStage).filter(
                (track) => track.url && track.volume > 0,
              )
              const first = tracks.at(0)
              const remaining = tracks.slice(1)
              setPreviewTrack(
                playing === key || !first
                  ? null
                  : {
                      key,
                      value: first,
                      remaining,
                    },
              )
            }}
          >
            {playing === key ? (
              <Square className="size-4" />
            ) : (
              <Play className="size-4" />
            )}
          </NativeButton>
        </div>
        {failed === key && (
          <p role="status" className="text-muted-foreground text-xs">
            {t("extensions:cardAudio.previewError")}
          </p>
        )}
        {kind === "scene" &&
          target.key === "scene" &&
          mode === "custom" &&
          value.url && (
            <div
              className="flex flex-wrap items-center gap-2 text-xs"
              data-testid="scene-song-timing"
            >
              <label>
                {t("extensions:audio.fade")}{" "}
                <input
                  type="number"
                  min={0}
                  max={5000}
                  value={sceneAudio?.fadeMs ?? 400}
                  data-testid="scene-song-fade"
                  className="border-accent bg-background w-20 rounded border p-1"
                  onChange={(event) =>
                    changeScenePlayback({
                      fadeMs: Math.max(
                        0,
                        Math.min(5000, Number(event.target.value) || 0),
                      ),
                    })
                  }
                />
              </label>
              <label>
                {t("extensions:studio.scene.overlays.startSec")}{" "}
                <input
                  type="number"
                  min={0}
                  max={3600}
                  step={0.1}
                  value={sceneAudio?.startOffsetSeconds ?? 0}
                  data-testid="scene-song-offset"
                  className="border-accent bg-background w-20 rounded border p-1"
                  onChange={(event) =>
                    changeScenePlayback({
                      startOffsetSeconds: Math.max(
                        0,
                        Math.min(3600, Number(event.target.value) || 0),
                      ),
                    })
                  }
                />
              </label>
              <output data-testid="scene-song-duration">
                {duration?.url === value.url
                  ? `${t("extensions:audio.duration")}: ${duration.seconds.toFixed(1)} s`
                  : t("extensions:audio.durationAfterPreview")}
              </output>
            </div>
          )}
        {mode === "custom" && value.url && (
          <div className="flex items-center gap-2 text-xs">
            {target.kind === "music" && (
              <label className="flex items-center gap-1.5">
                <input
                  type="checkbox"
                  className="accent-primary"
                  checked={value.loop}
                  data-testid={`card-audio-loop-${key}`}
                  onChange={(event) =>
                    change(target, {
                      mode: "custom",
                      url: value.url,
                      volume: value.volume,
                      loop: event.target.checked,
                    })
                  }
                />
                {t(
                  value.loop
                    ? "extensions:cardAudio.loop"
                    : "extensions:audio.playOnce",
                )}
              </label>
            )}
            <input
              className="accent-primary min-w-0 flex-1"
              type="range"
              min={0}
              max={1}
              step={0.05}
              data-testid={`card-audio-volume-${key}`}
              aria-label={t("extensions:audioPacks.volumeFor", { name: label })}
              value={value.volume}
              onChange={(event) => {
                const volume = Number(event.target.value)

                if (isTimer) {
                  change(target, undefined, { mode: "volume", volume })
                } else {
                  change(target, {
                    mode: "custom",
                    url: value.url,
                    volume,
                    loop: value.loop,
                  })
                }
              }}
            />
            <span className="text-muted-foreground tabular-nums">
              {Math.round(value.volume * 100)}%
            </span>
          </div>
        )}
      </div>
    )
  }
  let groupKind: "scene" | "survey" | "quiz" = "quiz"

  if (kind === "scene") {
    groupKind = "scene"
  } else if (selectedKind === "survey") {
    groupKind = "survey"
  }

  const groups = cardEffectGroups(groupKind, scene)

  return (
    <details
      className="border-accent rounded-xl border"
      data-testid="card-audio-config"
      data-studio-help="audio"
      open={expanded}
      onToggle={(event) => {
        setExpanded(event.currentTarget.open)

        if (!event.currentTarget.open) {
          stopPreview()
          setPicking(null)
        }
      }}
    >
      <summary className="flex cursor-pointer list-none items-center gap-2 px-3 py-3 text-sm font-semibold [&::-webkit-details-marker]:hidden">
        <Volume2 className="size-4 shrink-0" />
        {t("extensions:cardAudio.soundAndEffects")}
        <ChevronDown
          className={`ms-auto size-4 shrink-0 transition-transform ${expanded ? "rotate-180" : ""}`}
          aria-hidden="true"
        />
      </summary>
      {expanded && (
        <div
          data-testid="card-audio-section"
          className="flex min-w-0 flex-col gap-4 px-3 pb-3"
        >
          {kind === "scene"
            ? row(
                { kind: "music", key: "scene" },
                t("extensions:cardAudio.backgroundMusic"),
              )
            : QUESTION_SLOTS.map(({ key, slot }) =>
                row(
                  { kind: "music", key },
                  t(`extensions:audioPacks.slots.${slot}`),
                ),
              )}
          {groups.length > 0 && (
            <details className="group border-accent border-t pt-3">
              <summary className="flex cursor-pointer list-none items-center gap-2 text-xs font-semibold [&::-webkit-details-marker]:hidden">
                <Sparkles className="size-3.5 shrink-0" aria-hidden="true" />
                {t("extensions:audioPacks.effects")}
                <ChevronDown
                  className="ms-auto size-3.5 shrink-0 transition-transform group-open:rotate-180"
                  aria-hidden="true"
                />
              </summary>
              <div className="mt-3 flex flex-col gap-4">
                {groups.map((group) => (
                  <div key={group.key} className="flex flex-col gap-3">
                    {group.key !== "effects" && (
                      <span className="text-muted-foreground text-xs">
                        {t(`extensions:audioPacks.slots.${group.key}`)}
                      </span>
                    )}
                    {visibleSoundEffectIds(group.ids).map((id) =>
                      row(
                        { kind: "effect", key: id },
                        t(
                          `extensions:audioPacks.events.${id === "timer-tick" ? "timer-sound" : id}`,
                        ),
                      ),
                    )}
                  </div>
                ))}
              </div>
            </details>
          )}
        </div>
      )}
      {expanded && previewTrack?.value.url && (
        <AudioCuePlayer
          key={`${previewTrack.key}:${previewTrack.remaining?.length ?? 0}`}
          gameId="card-audio-editor-preview"
          screenKey={previewTrack.key}
          sceneAudio={{ mode: "custom", ...previewTrack.value }}
          onEnded={() =>
            setPreviewTrack((current) => {
              if (!current || current !== previewTrack) {
                return current
              }

              const queue = current.remaining ?? []
              const next = queue.at(0)
              const remaining = queue.slice(1)

              return next ? { key: current.key, value: next, remaining } : null
            })
          }
          onDuration={(seconds, url) => setDuration({ seconds, url })}
          onError={() => {
            setFailed(previewTrack.key)
            stopPreview()
          }}
        />
      )}
      <MediaLibrary
        open={picking !== null}
        onOpenChange={(open) => {
          if (!open) {
            setPicking(null)
          }
        }}
        onSelect={selectAudio}
        acceptType="audio"
      />
    </details>
  )
}

export default function CardAudioConfig(props: CardAudioConfigProps = {}) {
  const { currentQuestionId } = useQuizzEditor()
  const { selectedTimelineId } = useStudioEditor()

  // A pending picker or audition must never write into the next selected card.
  return (
    <CardAudioPanel
      key={`${props.kind ?? "question"}:${selectedTimelineId ?? currentQuestionId}`}
      {...props}
    />
  )
}
