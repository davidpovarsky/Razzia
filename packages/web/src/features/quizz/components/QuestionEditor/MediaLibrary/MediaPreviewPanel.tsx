import { useState } from "react"
import { useTranslation } from "react-i18next"
import {
  ChevronDown,
  Pause,
  Pencil,
  Play,
  Square,
  Volume2,
  VolumeX,
  X,
} from "lucide-react"
import NativeButton from "@razzia/web/components/Button"
import {
  mediaLibraryMetadataSchema,
  type MediaLibraryMetadata,
} from "@razzia/extensions/core"
import { formatPreviewClock, MediaMetadata } from "./MediaMetadata"
import {
  categorySupportsType,
  type MediaCategory,
  type MediaLibraryItem,
} from "./media-library-model"
import type { useMediaAudioPreview } from "./use-media-audio-preview"

const inputClass =
  "border-accent bg-background text-foreground w-full rounded-md border px-2 py-1.5 text-sm"
const buttonClass =
  "bg-muted text-foreground rounded-md px-3 py-2 text-sm font-semibold"

function MetadataEditor({
  item,
  onSave,
}: {
  item: MediaLibraryItem
  onSave: (metadata: MediaLibraryMetadata) => Promise<boolean>
}) {
  const { t } = useTranslation()
  const [category, setCategory] = useState<MediaCategory>(
    item.library.category ?? "other",
  )
  const [mood, setMood] = useState(item.library.mood ?? "")
  const [tags, setTags] = useState((item.library.tags ?? []).join(", "))
  const [loop, setLoop] = useState(
    item.library.loop === undefined ? "unknown" : String(item.library.loop),
  )
  const [seamless, setSeamless] = useState(
    item.library.seamlessLoop === undefined
      ? "unknown"
      : String(item.library.seamlessLoop),
  )
  const [status, setStatus] = useState<"idle" | "saving" | "saved" | "error">(
    "idle",
  )
  const save = async () => {
    const parsed = mediaLibraryMetadataSchema.safeParse({
      ...item.library,
      category,
      mood: mood.trim() || undefined,
      tags: [
        ...new Set(
          tags
            .split(",")
            .map((tag) => tag.trim())
            .filter(Boolean),
        ),
      ],
      loop: loop === "unknown" ? undefined : loop === "true",
      seamlessLoop: seamless === "unknown" ? undefined : seamless === "true",
    })

    if (!parsed.success) {
      setStatus("error")

      return
    }

    setStatus("saving")
    setStatus((await onSave(parsed.data)) ? "saved" : "error")
  }

  return (
    <details className="group border-accent mt-3 border-t pt-3">
      <summary className="text-foreground flex cursor-pointer list-none items-center gap-2 text-sm font-semibold [&::-webkit-details-marker]:hidden">
        <Pencil className="size-4 shrink-0" aria-hidden="true" />
        {t("extensions:mediaLibrary.editMetadata")}
        <ChevronDown
          className="ms-auto size-4 shrink-0 transition-transform group-open:rotate-180"
          aria-hidden="true"
        />
      </summary>
      <div className="mt-3 space-y-3">
        <label className="block text-sm">
          {t("extensions:mediaLibrary.category")}
          <select
            className={inputClass}
            aria-label={t("extensions:mediaLibrary.category")}
            value={category}
            onChange={(event) => {
              setCategory(event.target.value as MediaCategory)
              setStatus("idle")
            }}
          >
            {(["music", "sfx", "background", "other"] as const)
              .filter((value) => categorySupportsType(value, item.type))
              .map((value) => (
                <option key={value} value={value}>
                  {t(`extensions:mediaLibrary.categories.${value}`)}
                </option>
              ))}
          </select>
        </label>
        <label className="block text-sm">
          {t("extensions:mediaLibrary.mood")}
          <input
            className={inputClass}
            maxLength={48}
            aria-label={t("extensions:mediaLibrary.mood")}
            value={mood}
            onChange={(event) => {
              setMood(event.target.value)
              setStatus("idle")
            }}
          />
        </label>
        <label className="block text-sm">
          {t("extensions:mediaLibrary.tags")}
          <input
            className={inputClass}
            maxLength={600}
            aria-label={t("extensions:mediaLibrary.tags")}
            value={tags}
            onChange={(event) => {
              setTags(event.target.value)
              setStatus("idle")
            }}
            aria-describedby={"media-tags-hint"}
          />
        </label>
        <p id="media-tags-hint" className="text-muted-foreground text-xs">
          {t("extensions:mediaLibrary.tagsHint")}
        </p>
        {item.type === "audio" && (
          <>
            <label className="block text-sm">
              {t("extensions:mediaLibrary.loopSetting")}
              <select
                className={inputClass}
                aria-label={t("extensions:mediaLibrary.loopSetting")}
                value={loop}
                onChange={(event) => {
                  setLoop(event.target.value)
                  setStatus("idle")
                }}
              >
                <option value="unknown">
                  {t("extensions:mediaLibrary.unknown")}
                </option>
                <option value="true">
                  {t("extensions:mediaLibrary.loop")}
                </option>
                <option value="false">
                  {t("extensions:mediaLibrary.oneShot")}
                </option>
              </select>
            </label>
            <label className="block text-sm">
              {t("extensions:mediaLibrary.seamlessSetting")}
              <select
                className={inputClass}
                aria-label={t("extensions:mediaLibrary.seamlessSetting")}
                value={seamless}
                onChange={(event) => {
                  setSeamless(event.target.value)
                  setStatus("idle")
                }}
              >
                <option value="unknown">
                  {t("extensions:mediaLibrary.unknown")}
                </option>
                <option value="true">
                  {t("extensions:mediaLibrary.confirmed")}
                </option>
                <option value="false">
                  {t("extensions:mediaLibrary.notSeamless")}
                </option>
              </select>
            </label>
            <p className="text-muted-foreground text-xs">
              {t("extensions:mediaLibrary.seamlessAuthorHint")}
            </p>
          </>
        )}
        <NativeButton
          type="button"
          className={buttonClass}
          disabled={status === "saving"}
          onClick={() => void save()}
        >
          {t(
            status === "saving"
              ? "extensions:mediaLibrary.saving"
              : "extensions:mediaLibrary.saveMetadata",
          )}
        </NativeButton>
        <p role="status" className="text-muted-foreground text-xs">
          {status === "saved" && t("extensions:mediaLibrary.metadataSaved")}
          {status === "error" &&
            t("extensions:mediaLibrary.metadataSaveFailed")}
        </p>
      </div>
    </details>
  )
}

export function MediaPreviewPanel({
  item,
  audio,
  disabled,
  onClose,
  onSelect,
  onMeasure,
  onSaveMetadata,
}: {
  item: MediaLibraryItem
  audio: ReturnType<typeof useMediaAudioPreview>
  disabled: boolean
  onClose: () => void
  onSelect: () => void
  onMeasure: (duration: number) => void
  onSaveMetadata: (metadata: MediaLibraryMetadata) => Promise<boolean>
}) {
  const { t } = useTranslation()
  const [visualFailed, setVisualFailed] = useState(false)
  const [scrim, setScrim] = useState(true)
  const isCurrent = audio.state.url === item.url
  const status = isCurrent ? audio.state.status : "idle"
  const active = status === "playing" || status === "loading"
  const duration = isCurrent
    ? (audio.state.durationSeconds ?? item.library.durationSeconds)
    : item.library.durationSeconds
  const currentTime = isCurrent ? audio.state.currentTime : 0
  const statusLabels = {
    idle: "ready",
    loading: "loadingAudio",
    playing: "playing",
    paused: "paused",
    error: "playbackFailed",
  }
  const label =
    status === "error" && audio.state.error === "blocked"
      ? "playbackBlocked"
      : statusLabels[status]

  return (
    <aside
      aria-label={t("extensions:mediaLibrary.preview")}
      data-testid="media-preview-panel"
      className="border-accent bg-muted/30 max-h-[65%] w-full shrink-0 overflow-y-auto rounded-xl border p-3 lg:max-h-full lg:w-80"
    >
      <div className="flex items-start justify-between gap-3">
        <h3 className="text-foreground text-sm font-semibold break-words">
          {item.label}
        </h3>
        <NativeButton
          type="button"
          onClick={onClose}
          aria-label={t("extensions:mediaLibrary.closePreview")}
          className="text-muted-foreground shrink-0 rounded bg-transparent p-1"
        >
          <X className="size-4" aria-hidden />
        </NativeButton>
      </div>
      <div className="mt-2">
        <MediaMetadata item={item} />
      </div>
      {item.library.tags?.length ? (
        <p className="text-muted-foreground mt-2 text-xs break-words">
          {item.library.tags.join(" · ")}
        </p>
      ) : null}
      {item.type === "audio" ? (
        <div className="mt-3 space-y-3">
          <p
            role="status"
            data-testid="media-preview-status"
            className="text-muted-foreground text-sm"
          >
            {t(`extensions:mediaLibrary.${label}`)}
          </p>
          <div className="flex items-center gap-2">
            <NativeButton
              type="button"
              disabled={disabled}
              className={buttonClass}
              aria-label={t(
                active
                  ? "extensions:mediaLibrary.pause"
                  : "extensions:mediaLibrary.play",
              )}
              onClick={() =>
                active
                  ? audio.pause()
                  : void audio.play(item.url, {
                      loop: item.library.loop === true,
                    })
              }
            >
              {active ? (
                <Pause className="size-4" aria-hidden />
              ) : (
                <Play className="size-4" aria-hidden />
              )}
            </NativeButton>
            <NativeButton
              type="button"
              className={buttonClass}
              disabled={!isCurrent}
              aria-label={t("extensions:mediaLibrary.stop")}
              onClick={audio.stop}
            >
              <Square className="size-4" aria-hidden />
            </NativeButton>
            <span
              dir="ltr"
              className="text-muted-foreground text-xs tabular-nums"
            >
              {formatPreviewClock(currentTime)} /{" "}
              {duration === undefined
                ? t("extensions:mediaLibrary.unknown")
                : formatPreviewClock(duration)}
            </span>
          </div>
          <div className="flex items-center gap-2">
            <NativeButton
              type="button"
              className={buttonClass}
              aria-pressed={audio.state.muted}
              aria-label={t(
                audio.state.muted
                  ? "extensions:mediaLibrary.unmute"
                  : "extensions:mediaLibrary.mute",
              )}
              onClick={() => audio.setMuted(!audio.state.muted)}
            >
              {audio.state.muted ? (
                <VolumeX className="size-4" aria-hidden />
              ) : (
                <Volume2 className="size-4" aria-hidden />
              )}
            </NativeButton>
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={audio.state.volume}
              aria-label={t("extensions:mediaLibrary.volume")}
              onChange={(event) => audio.setVolume(Number(event.target.value))}
              className="accent-primary min-w-0 flex-1"
            />
            <span
              dir="ltr"
              className="text-muted-foreground text-xs tabular-nums"
            >
              {Math.round(audio.state.volume * 100)}%
            </span>
          </div>
        </div>
      ) : (
        <div className="mt-3">
          <div className="relative aspect-video overflow-hidden rounded-lg bg-black">
            {item.type === "image" ? (
              <img
                src={item.url}
                alt={item.label}
                className="size-full object-contain"
                onError={() => setVisualFailed(true)}
              />
            ) : (
              <video
                src={item.url}
                controls
                preload="metadata"
                className="size-full object-contain"
                onError={() => setVisualFailed(true)}
                onLoadedMetadata={(event) =>
                  onMeasure(event.currentTarget.duration)
                }
              />
            )}
            {item.categories.includes("background") && scrim && (
              <div
                aria-hidden
                className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/60 via-transparent to-black/20"
              />
            )}
          </div>
          {item.categories.includes("background") && (
            <label className="text-muted-foreground mt-2 flex items-center gap-2 text-xs">
              <input
                type="checkbox"
                checked={scrim}
                onChange={(event) => setScrim(event.target.checked)}
              />
              {t("extensions:mediaLibrary.showScrim")}
            </label>
          )}
          {visualFailed && (
            <p role="status" className="mt-2 text-sm text-red-600">
              {t("extensions:mediaLibrary.previewFailed")}
            </p>
          )}
        </div>
      )}
      <NativeButton
        type="button"
        disabled={disabled}
        onClick={onSelect}
        className="bg-primary text-primary-foreground mt-3 w-full rounded-lg px-3 py-2 text-sm font-semibold"
      >
        {t("quizz:media.use")}
      </NativeButton>
      {!item.builtIn && <MetadataEditor item={item} onSave={onSaveMetadata} />}
    </aside>
  )
}
