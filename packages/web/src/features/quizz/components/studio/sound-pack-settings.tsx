import { useCallback, useEffect, useRef, useState } from "react"
import { useTranslation } from "react-i18next"
import {
  ChevronDown,
  Music,
  Play,
  Save,
  Sparkles,
  Square,
  Wand2,
} from "lucide-react"
import {
  BUILT_IN_SOUND_PACKS,
  CUE_IDS,
  SOUNDTRACK_SLOT_IDS,
  SOUND_EFFECT_IDS,
  createPlatformAudioExtras,
  resolvePlatformAudioDefaults,
  resolvePlatformSoundEffect,
  resolveSoundPack,
  selectSoundPack,
  soundPackSchema,
  type AudioExtras,
  type AudioCueSetting,
  type CardAudioCueOverride,
  type CueId,
  type SoundEffectId,
  type SoundPack,
  type SoundtrackSetting,
  type SoundtrackSlotId,
} from "@razzia/extensions/core"
import type { UploadedMedia } from "@razzia/common/types/game"
import Button from "@razzia/web/components/Button"
import Card from "@razzia/web/components/Card"
import Input from "@razzia/web/components/Input"
import MediaLibrary from "@razzia/web/features/quizz/components/QuestionEditor/MediaLibrary"
import { useQuizzEditor } from "@razzia/web/features/quizz/contexts/quizz-editor-context"
import { ensureSession, getClientId } from "@razzia/web/lib/session"
import { StudioSelect } from "./studio-select"
import {
  editTimerSound,
  timerSoundMode,
  timerSoundSummary,
  timerSoundTracks,
  visibleSoundEffectIds,
} from "./sound-pack-editor-model"
import { MoodPresetSettings } from "./mood-preset-settings"
import { moodPresetId, type MoodBackgroundFill } from "./mood-preset-model"

type Choice =
  | { kind: "soundtrack"; id: SoundtrackSlotId }
  | { kind: "cue"; id: CueId }
  | { kind: "effect"; id: SoundEffectId }
type Mode = "inherit" | "mute" | "custom"
interface ResolvedChoice {
  url?: string
  volume: number
  loop: boolean
}

function withoutKey<T>(
  values: Partial<Record<string, T>> | undefined,
  key: string,
) {
  return Object.fromEntries(
    Object.entries(values ?? {}).filter(([id]) => id !== key),
  )
}

/** One game-independent sound pack, with optional explicit game overrides. */
interface SoundPackSettingsProps {
  onMoodBackgroundChange?: (fill: MoodBackgroundFill | null) => void
}

export function SoundPackSettings({
  onMoodBackgroundChange,
}: SoundPackSettingsProps = {}) {
  const { t } = useTranslation()
  const { extras, setExtras, quizzId } = useQuizzEditor()
  const owner = getClientId()
  const [catalog, setCatalog] = useState<{
    owner: string
    packs: SoundPack[]
    digests: Record<string, string>
  } | null>(null)
  const [catalogFailed, setCatalogFailed] = useState(false)
  const [catalogRevision, setCatalogRevision] = useState(0)
  const [picker, setPicker] = useState<Choice | null>(null)
  const [previewing, setPreviewing] = useState<string | null>(null)
  const [previewError, setPreviewError] = useState(false)
  const [packName, setPackName] = useState("")
  const [saving, setSaving] = useState(false)
  const [saveState, setSaveState] = useState<
    "saved" | "error" | "conflict" | null
  >(null)
  const audioRef = useRef<HTMLAudioElement | null>(null)
  const source = extras?.audio ?? createPlatformAudioExtras()
  const resolved = resolvePlatformAudioDefaults(source)
  const selected = resolveSoundPack(source)
  const savedPacks = catalog?.owner === owner ? catalog.packs : []
  const available = [...BUILT_IN_SOUND_PACKS, selected, ...savedPacks].filter(
    (pack, index, packs) =>
      packs.findIndex((candidate) => candidate.id === pack.id) === index,
  )
  const releasePreview = useCallback(() => {
    const player = audioRef.current
    audioRef.current = null

    if (player) {
      player.onended = null
      player.onerror = null
      player.pause()
      player.currentTime = 0
      player.removeAttribute("src")
    }
  }, [])
  const stopPreview = useCallback(() => {
    releasePreview()
    setPreviewing(null)
  }, [releasePreview])

  useEffect(() => releasePreview, [releasePreview])
  useEffect(() => {
    // oxlint-disable-next-line react/set-state-in-effect -- Stop the external player and dismiss its picker on a game/account change.
    stopPreview()
    setPicker(null)
  }, [quizzId, owner, stopPreview])
  useEffect(() => {
    // oxlint-disable-next-line react/set-state-in-effect -- A source change revokes the old HTMLAudioElement's playback ownership.
    stopPreview()
  }, [extras?.audio, stopPreview])

  useEffect(() => {
    const controller = new AbortController()
    // oxlint-disable-next-line react/set-state-in-effect -- Reset an external request failure before the replacement request.
    setCatalogFailed(false)
    void ensureSession()
      .then(async ({ token }) => {
        const response = await fetch("/api/sound-packs", {
          headers: { Authorization: `Bearer ${token}` },
          cache: "no-store",
          signal: AbortSignal.any([
            controller.signal,
            AbortSignal.timeout(10_000),
          ]),
        })

        if (!response.ok) {
          throw new Error("Sound pack catalog unavailable")
        }

        const body = (await response.json()) as {
          packs?: unknown
          digests?: Record<string, string>
        }

        if (!Array.isArray(body.packs)) {
          throw new Error("Invalid sound pack catalog")
        }

        const packs = body.packs.map((pack) => soundPackSchema.parse(pack))

        if (!controller.signal.aborted && getClientId() === owner) {
          setCatalog({ owner, packs, digests: body.digests ?? {} })
        }
      })
      .catch(() => {
        if (!controller.signal.aborted && getClientId() === owner) {
          setCatalogFailed(true)
        }
      })

    return () => controller.abort()
  }, [owner, catalogRevision])

  const update = (change: (audio: AudioExtras) => AudioExtras) => {
    stopPreview()
    setSaveState(null)
    setExtras((previous) => {
      if (!previous) {
        return previous
      }

      const next = change(previous.audio)

      return {
        ...previous,
        audio: {
          ...next,
          packId: next.packId ?? resolveSoundPack(previous.audio).id,
        },
      }
    })
  }
  const baseCue = (id: CueId) => selected.cues[id]
  const resolveTimerStage = (id: SoundEffectId) =>
    resolvePlatformSoundEffect(id, source) ?? { volume: 0, loop: false }
  const effective = (choice: Choice): ResolvedChoice => {
    if (choice.kind === "cue") {
      const cue = resolved.cues[choice.id]

      return {
        url: cue.enabled ? cue.url : undefined,
        volume: cue.volume,
        loop: cue.loop,
      }
    }

    if (choice.kind === "effect") {
      if (choice.id === "timer-tick") {
        return timerSoundSummary(resolveTimerStage)
      }

      return (
        resolvePlatformSoundEffect(choice.id, source) ?? {
          volume: 0,
          loop: false,
        }
      )
    }

    const bed = resolved.soundtrack?.[choice.id]

    // Voting remains cue-owned when a pack has no separate voting bed.
    if (!bed && choice.id === "voting") {
      const cue = resolved.cues.answersMusic

      return {
        url: cue.enabled ? cue.url : undefined,
        volume: cue.volume,
        loop: cue.loop,
      }
    }

    return {
      url: bed?.mode === "media" ? bed.url : undefined,
      volume: bed?.volume ?? 0.35,
      loop: bed?.loop ?? true,
    }
  }
  const savedMode = (choice: Choice): Mode => {
    if (choice.kind === "cue") {
      const cue = source.cues[choice.id]

      if (!cue.enabled) {
        return "mute"
      }

      return cue.source === "media" ? "custom" : "inherit"
    }

    if (choice.kind === "effect" && choice.id === "timer-tick") {
      return timerSoundMode(source.effects)
    }

    const value =
      choice.kind === "effect"
        ? source.effects?.[choice.id]
        : source.soundtrack?.[choice.id]

    if (
      choice.kind === "soundtrack" &&
      choice.id === "voting" &&
      (!value || value.mode === "inherit")
    ) {
      const cue = source.cues.answersMusic

      if (!cue.enabled) {
        return "mute"
      }

      return cue.source === "media" ? "custom" : "inherit"
    }

    if (value?.mode === "mute") {
      return "mute"
    }

    return value?.mode === "media" || value?.mode === "custom"
      ? "custom"
      : "inherit"
  }
  const setMode = (choice: Choice, mode: string) => {
    if (mode === "custom") {
      stopPreview()
      setPicker(choice)

      return
    }

    update((audio) => {
      if (choice.kind === "cue") {
        const inherited = {
          ...baseCue(choice.id),
          source: "default" as const,
          url: undefined,
        }

        return {
          ...audio,
          cues: {
            ...audio.cues,
            [choice.id]:
              mode === "mute" ? { ...inherited, enabled: false } : inherited,
          },
        }
      }

      if (choice.kind === "effect") {
        if (choice.id === "timer-tick") {
          return {
            ...audio,
            effects: editTimerSound(audio.effects, resolveTimerStage, {
              mode: mode === "mute" ? "mute" : "inherit",
            }),
          }
        }

        return {
          ...audio,
          effects:
            mode === "mute"
              ? {
                  ...audio.effects,
                  [choice.id]: { mode: "mute", volume: 0, loop: false },
                }
              : withoutKey(audio.effects, choice.id),
        }
      }

      const bed = resolved.soundtrack?.[choice.id]

      if (choice.id === "voting" && mode === "inherit") {
        return {
          ...audio,
          cues: {
            ...audio.cues,
            answersMusic: {
              ...baseCue("answersMusic"),
              source: "default",
              url: undefined,
            },
          },
          soundtrack: withoutKey(audio.soundtrack, "voting"),
        }
      }

      return {
        ...audio,
        soundtrack:
          mode === "mute"
            ? {
                ...audio.soundtrack,
                [choice.id]: {
                  mode: "mute",
                  volume: bed?.volume ?? 0.35,
                  loop: bed?.loop ?? true,
                  fadeMs: bed?.fadeMs ?? 650,
                  startOffsetSeconds: bed?.startOffsetSeconds ?? 0,
                },
              }
            : withoutKey(audio.soundtrack, choice.id),
      }
    })
  }
  const applyMedia = (item: UploadedMedia) => {
    if (!picker) {
      return
    }

    const choice = picker
    const current = effective(choice)
    update((audio) => {
      if (choice.kind === "cue") {
        return {
          ...audio,
          cues: {
            ...audio.cues,
            [choice.id]: {
              ...baseCue(choice.id),
              source: "media",
              url: item.url,
              enabled: true,
              volume: current.volume > 0 ? current.volume : 0.8,
            } satisfies AudioCueSetting,
          },
        }
      }

      if (choice.kind === "effect") {
        if (choice.id === "timer-tick") {
          return {
            ...audio,
            effects: editTimerSound(audio.effects, resolveTimerStage, {
              mode: "recording",
              url: item.url,
            }),
          }
        }

        return {
          ...audio,
          effects: {
            ...audio.effects,
            [choice.id]: {
              mode: "custom",
              url: item.url,
              volume: current.volume > 0 ? current.volume : 0.8,
              loop: false,
            } satisfies CardAudioCueOverride,
          },
        }
      }

      const base = resolved.soundtrack?.[choice.id]

      return {
        ...audio,
        soundtrack: {
          ...audio.soundtrack,
          [choice.id]: {
            ...base,
            mode: "media",
            url: item.url,
            volume: current.volume > 0 ? current.volume : 0.35,
            loop: base?.loop ?? true,
            fadeMs: base?.fadeMs ?? 650,
            startOffsetSeconds: base?.startOffsetSeconds ?? 0,
          } satisfies SoundtrackSetting,
        },
      }
    })
    setPicker(null)
  }
  const setLevel = (choice: Choice, volume: number, loop: boolean) => {
    update((audio) => {
      if (choice.kind === "cue") {
        return {
          ...audio,
          cues: {
            ...audio.cues,
            [choice.id]: { ...audio.cues[choice.id], volume, loop },
          },
        }
      }

      if (choice.kind === "effect") {
        if (choice.id === "timer-tick") {
          return {
            ...audio,
            effects: editTimerSound(audio.effects, resolveTimerStage, {
              mode: "volume",
              volume,
            }),
          }
        }

        return {
          ...audio,
          effects: {
            ...audio.effects,
            [choice.id]: {
              ...audio.effects?.[choice.id],
              mode: "custom",
              url: effective(choice).url,
              volume,
              loop,
            },
          },
        }
      }

      const bed = resolved.soundtrack?.[choice.id]

      return {
        ...audio,
        soundtrack: {
          ...audio.soundtrack,
          [choice.id]: {
            ...bed,
            mode: "media",
            url: effective(choice).url,
            volume,
            loop,
            fadeMs: bed?.fadeMs ?? 650,
            startOffsetSeconds: bed?.startOffsetSeconds ?? 0,
          },
        },
      }
    })
  }
  const preview = (key: string, value: ResolvedChoice, stages = [value]) => {
    const wasPlaying = previewing === key
    stopPreview()
    setPreviewError(false)
    const tracks = stages.filter((track) => track.url && track.volume > 0)

    if (wasPlaying || tracks.length === 0) {
      return
    }

    setPreviewing(key)
    const play = (index: number) => {
      const track = tracks.at(index)

      if (!track?.url) {
        stopPreview()

        return
      }

      const player = new Audio(track.url)
      audioRef.current = player
      player.volume = track.volume
      player.loop = track.loop
      const finish = (failed = false) => {
        if (audioRef.current !== player) {
          return
        }

        if (failed) {
          stopPreview()
          setPreviewError(true)
        } else {
          releasePreview()
          play(index + 1)
        }
      }
      player.onended = () => finish()
      player.onerror = () => finish(true)
      void player
        .play()
        .then(() => {
          if (audioRef.current !== player) {
            player.pause()
          }
        })
        .catch(() => finish(true))
    }
    play(0)
  }
  const savePack = async (replace = false) => {
    if ((!replace && !packName.trim()) || saving) {
      return
    }

    setSaving(true)
    setSaveState(null)
    stopPreview()
    const pack: SoundPack = {
      id: replace ? selected.id : `sound-pack-${crypto.randomUUID()}`,
      name: replace ? selected.name : packName.trim(),
      version: 1,
      cues: resolved.cues,
      soundtrack: resolved.soundtrack,
      effects: Object.fromEntries(
        SOUND_EFFECT_IDS.map((id) => {
          const effect = resolvePlatformSoundEffect(id, source)

          return [
            id,
            effect?.url
              ? {
                  mode: "custom",
                  url: effect.url,
                  volume: effect.volume,
                  loop: effect.loop,
                }
              : { mode: "mute", volume: 0, loop: false },
          ]
        }),
      ),
    }

    try {
      const { token } = await ensureSession()
      const response = await fetch("/api/sound-packs", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          pack,
          ...(replace
            ? {
                expectedDigest:
                  catalog?.owner === owner
                    ? catalog.digests[selected.id]
                    : undefined,
              }
            : {}),
        }),
        signal: AbortSignal.timeout(15_000),
      })

      if (response.status === 409) {
        if (getClientId() === owner) {
          setSaveState("conflict")
          setCatalogRevision((value) => value + 1)
        }

        return
      }

      if (!response.ok) {
        throw new Error("Sound pack save failed")
      }

      const result = (await response.json()) as { digest: string }

      if (getClientId() === owner) {
        setCatalog((previous) => ({
          owner,
          packs: [
            ...(previous?.owner === owner
              ? previous.packs.filter((value) => value.id !== pack.id)
              : []),
            pack,
          ],
          digests: {
            ...(previous?.owner === owner ? previous.digests : {}),
            [pack.id]: result.digest,
          },
        }))
        setPackName("")
        setSaveState("saved")
      }
    } catch {
      if (getClientId() === owner) {
        setSaveState("error")
      }
    } finally {
      if (getClientId() === owner) {
        setSaving(false)
      }
    }
  }
  const saveMessageKey = saveState === "saved" ? "saved" : "saveError"
  const row = (choice: Choice, label: string) => {
    const key = `${choice.kind}-${choice.id}`
    const mode = savedMode(choice)
    const value = effective(choice)

    return (
      <div
        key={key}
        className="border-accent flex flex-col gap-2 rounded-xl border p-3"
        data-testid={`sound-pack-${key}`}
      >
        <div className="flex flex-wrap items-center gap-2">
          <span className="min-w-32 flex-1 text-sm font-medium">{label}</span>
          <StudioSelect
            ariaLabel={label}
            dataTestId={`sound-pack-mode-${key}`}
            value={mode}
            onChange={(next) => setMode(choice, next)}
            className="w-auto min-w-40"
            items={[
              { value: "inherit", label: t("extensions:audioPacks.inherit") },
              { value: "mute", label: t("extensions:audioPacks.mute") },
              { value: "custom", label: t("extensions:audioPacks.choose") },
            ]}
          />
          <Button
            type="button"
            size="sm"
            className="bg-accent text-accent-foreground min-h-10"
            disabled={!value.url || value.volume === 0}
            aria-label={t(
              previewing === key
                ? "extensions:audioPacks.stop"
                : "extensions:audioPacks.play",
              { name: label },
            )}
            onClick={() =>
              preview(
                key,
                value,
                choice.kind === "effect" && choice.id === "timer-tick"
                  ? timerSoundTracks(resolveTimerStage)
                  : [value],
              )
            }
          >
            {previewing === key ? (
              <Square className="size-4" />
            ) : (
              <Play className="size-4" />
            )}
          </Button>
        </div>
        {mode === "custom" && (
          <div className="flex flex-wrap items-center gap-3">
            <Button
              type="button"
              size="sm"
              className="bg-accent text-accent-foreground max-w-full min-w-0"
              onClick={() => {
                stopPreview()
                setPicker(choice)
              }}
            >
              <Music className="size-4 shrink-0" />
              <span className="truncate">
                {choice.kind === "effect" && choice.id === "timer-tick"
                  ? t("extensions:audioPacks.events.timer-sound")
                  : (value.url?.split("/").at(-1) ??
                    t("extensions:audioPacks.choose"))}
              </span>
            </Button>
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={value.volume}
              aria-label={t("extensions:audioPacks.volumeFor", { name: label })}
              className="accent-primary w-28"
              onChange={(event) =>
                setLevel(choice, Number(event.target.value), value.loop)
              }
            />
            <span className="text-muted-foreground text-xs">
              {Math.round(value.volume * 100)}%
            </span>
            {choice.kind !== "effect" && (
              <label className="flex items-center gap-2 text-xs">
                <input
                  type="checkbox"
                  checked={value.loop}
                  className="accent-primary"
                  onChange={(event) =>
                    setLevel(choice, value.volume, event.target.checked)
                  }
                />
                {t("extensions:cardAudio.loop")}
              </label>
            )}
          </div>
        )}
      </div>
    )
  }

  if (!extras) {
    return null
  }

  return (
    <section data-testid="studio-sound-packs" data-studio-help="audio">
      <Card className="flex w-full max-w-none flex-col gap-4 p-6 md:p-8">
        <h2 className="flex items-center gap-2 text-lg font-bold">
          <Music className="size-5" />
          {t("extensions:audioPacks.title")}
        </h2>
        <MoodPresetSettings
          key={`${owner}:${quizzId}`}
          audio={source}
          onChangeAudio={update}
          onChangeBackground={onMoodBackgroundChange}
          onPreview={preview}
          onStopPreview={stopPreview}
          previewing={previewing}
        />
        <StudioSelect
          value={selected.id}
          dataTestId="studio-sound-pack-select"
          ariaLabel={t("extensions:audioPacks.pack")}
          onChange={(id) => {
            const pack =
              savedPacks.find((value) => value.id === id) ??
              available.find((value) => value.id === id)

            if (pack) {
              update((audio) => selectSoundPack(audio, pack))
            }
          }}
          items={available.map((pack) => {
            const mood = moodPresetId({ packId: pack.id })

            return {
              value: pack.id,
              label: mood
                ? t(`extensions:moodPresets.names.${mood}`)
                : pack.name,
            }
          })}
        />
        {catalogFailed && (
          <div
            role="status"
            className="flex flex-wrap items-center gap-2 text-sm"
          >
            <span>{t("extensions:audioPacks.catalogUnavailable")}</span>
            <Button
              type="button"
              size="sm"
              className="bg-accent text-accent-foreground"
              onClick={() => setCatalogRevision((value) => value + 1)}
            >
              {t("extensions:audioPacks.retry")}
            </Button>
          </div>
        )}
        {previewError && (
          <p role="status" className="text-sm">
            {t("extensions:themes.previewUnavailable")}
          </p>
        )}
        <details
          className="group border-accent rounded-xl border p-3"
          onToggle={(event) => {
            if (!event.currentTarget.open) {
              stopPreview()
            }
          }}
        >
          <summary className="flex cursor-pointer list-none items-center gap-2 text-sm font-semibold [&::-webkit-details-marker]:hidden">
            <Music className="size-4 shrink-0" aria-hidden="true" />
            {t("extensions:audioPacks.music")}
            <ChevronDown
              className="ms-auto size-4 shrink-0 transition-transform group-open:rotate-180"
              aria-hidden="true"
            />
          </summary>
          <div className="mt-3 flex flex-col gap-2">
            {SOUNDTRACK_SLOT_IDS.map((id) =>
              row(
                { kind: "soundtrack", id },
                t(`extensions:audioPacks.slots.${id}`),
              ),
            )}
          </div>
        </details>
        <details
          className="group border-accent rounded-xl border p-3"
          onToggle={(event) => {
            if (!event.currentTarget.open) {
              stopPreview()
            }
          }}
        >
          <summary className="flex cursor-pointer list-none items-center gap-2 text-sm font-semibold [&::-webkit-details-marker]:hidden">
            <Sparkles className="size-4 shrink-0" aria-hidden="true" />
            {t("extensions:audioPacks.effects")}
            <ChevronDown
              className="ms-auto size-4 shrink-0 transition-transform group-open:rotate-180"
              aria-hidden="true"
            />
          </summary>
          <div className="mt-3 flex flex-col gap-2">
            {CUE_IDS.filter((id) => id !== "answersMusic").map((id) =>
              row(
                { kind: "cue", id },
                t(
                  `extensions:audio.cue${id.charAt(0).toUpperCase()}${id.slice(1)}`,
                ),
              ),
            )}
            <details className="group/anim mt-1">
              <summary className="flex cursor-pointer list-none items-center gap-2 text-sm font-medium [&::-webkit-details-marker]:hidden">
                <Wand2 className="size-3.5 shrink-0" aria-hidden="true" />
                {t("extensions:audioPacks.animationEffects")}
                <ChevronDown
                  className="ms-auto size-3.5 shrink-0 transition-transform group-open/anim:rotate-180"
                  aria-hidden="true"
                />
              </summary>
              <div className="mt-3 flex flex-col gap-2">
                {visibleSoundEffectIds(SOUND_EFFECT_IDS).map((id) =>
                  row(
                    { kind: "effect", id },
                    t(
                      `extensions:audioPacks.events.${id === "timer-tick" ? "timer-sound" : id}`,
                    ),
                  ),
                )}
              </div>
            </details>
          </div>
        </details>
        <details className="group border-accent rounded-xl border p-3">
          <summary className="flex cursor-pointer list-none items-center gap-2 text-sm font-semibold [&::-webkit-details-marker]:hidden">
            <Save className="size-4 shrink-0" aria-hidden="true" />
            {t("extensions:audioPacks.saveAs")}
            <ChevronDown
              className="ms-auto size-4 shrink-0 transition-transform group-open:rotate-180"
              aria-hidden="true"
            />
          </summary>
          {!BUILT_IN_SOUND_PACKS.some((pack) => pack.id === selected.id) &&
            savedPacks.some((pack) => pack.id === selected.id) &&
            catalog?.digests[selected.id] && (
              <div className="mt-3">
                <Button
                  type="button"
                  size="sm"
                  disabled={saving}
                  onClick={() => void savePack(true)}
                  data-testid="sound-pack-update"
                >
                  {t("extensions:audioPacks.update")}
                </Button>
              </div>
            )}
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <Input
              value={packName}
              onChange={(event) => {
                setPackName(event.target.value)
                setSaveState(null)
              }}
              maxLength={80}
              aria-label={t("extensions:audioPacks.name")}
              placeholder={t("extensions:audioPacks.name")}
              className="min-w-40 flex-1"
            />
            <Button
              type="button"
              size="sm"
              disabled={saving || !packName.trim()}
              onClick={() => void savePack()}
            >
              {t(
                saving
                  ? "extensions:audioPacks.saving"
                  : "extensions:audioPacks.save",
              )}
            </Button>
          </div>
          {saveState && (
            <p role="status" className="mt-2 text-sm">
              {t(
                `extensions:audioPacks.${saveState === "conflict" ? "conflict" : saveMessageKey}`,
              )}
            </p>
          )}
        </details>
        <MediaLibrary
          open={picker !== null}
          onOpenChange={(open) => {
            if (!open) {
              setPicker(null)
            }
          }}
          acceptType="audio"
          onSelect={applyMedia}
        />
      </Card>
    </section>
  )
}
