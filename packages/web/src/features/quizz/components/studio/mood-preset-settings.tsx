import { useState } from "react"
import { useTranslation } from "react-i18next"
import { Play, RotateCcw, Square } from "lucide-react"
import type { AudioExtras } from "@razzia/extensions/core"
import Button from "@razzia/web/components/Button"
import { StudioSelect } from "./studio-select"
import {
  MOOD_PRESETS,
  findMoodPreset,
  moodBackground,
  moodBackgroundPreview,
  moodPresetId,
  moodPreview,
  resetMoodPreset,
  selectMoodPreset,
  type MoodBackgroundFill,
  type MoodPresetId,
} from "./mood-preset-model"

interface MoodPresetSettingsProps {
  audio: AudioExtras
  onChangeAudio: (change: (audio: AudioExtras) => AudioExtras) => void
  /** Null restores the inherited game background; card-level overrides remain intact. */
  onChangeBackground?: (fill: MoodBackgroundFill | null) => void
  onPreview: (key: string, choice: ReturnType<typeof moodPreview>) => void
  onStopPreview: () => void
  previewing: string | null
}

/** Authoring only. Audition uses the existing sound-settings playback owner. */
export function MoodPresetSettings({
  audio,
  onChangeAudio,
  onChangeBackground,
  onPreview,
  onStopPreview,
  previewing,
}: MoodPresetSettingsProps) {
  const { t } = useTranslation()
  const [selected, setSelected] = useState<MoodPresetId>(
    () => moodPresetId(audio) ?? "classic",
  )
  const [includeMusic, setIncludeMusic] = useState(true)
  const [includeBackground, setIncludeBackground] = useState(false)
  const backgroundEnabled = Boolean(onChangeBackground && includeBackground)
  const canApply = includeMusic || backgroundEnabled
  const name = t(`extensions:moodPresets.names.${selected}`)
  const previewKey = `mood-${selected}`
  const playing = previewing === previewKey

  const apply = () => {
    onStopPreview()

    if (includeMusic) {
      onChangeAudio((current) => selectMoodPreset(current, selected))
    }

    if (backgroundEnabled) {
      onChangeBackground?.(moodBackground(selected))
    }
  }
  const reset = () => {
    onStopPreview()

    if (includeMusic) {
      onChangeAudio(resetMoodPreset)
    }

    if (backgroundEnabled) {
      onChangeBackground?.(null)
    }
  }

  return (
    <fieldset
      className="border-accent flex min-w-0 flex-col gap-3 rounded-xl border p-3"
      data-testid="mood-presets"
    >
      <legend className="px-1 text-sm font-semibold">
        {t("extensions:moodPresets.title")}
      </legend>
      <p className="text-muted-foreground text-sm">
        {t("extensions:moodPresets.description")}
      </p>
      <StudioSelect
        value={selected}
        ariaLabel={t("extensions:moodPresets.title")}
        dataTestId="mood-preset-select"
        items={MOOD_PRESETS.map((preset) => ({
          value: preset.id,
          label: t(`extensions:moodPresets.names.${preset.id}`),
        }))}
        onChange={(id) => {
          const preset = findMoodPreset(id)

          if (preset) {
            onStopPreview()
            setSelected(preset.id)
          }
        }}
      />
      <div
        role="img"
        aria-label={t("extensions:moodPresets.backgroundPreview", { name })}
        className="h-14 w-full rounded-lg"
        style={{ background: moodBackgroundPreview(selected) }}
        data-testid="mood-background-preview"
      />
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-sm">
        <label className="flex items-center gap-2">
          <input
            type="checkbox"
            checked={includeMusic}
            className="accent-primary"
            data-testid="mood-include-music"
            onChange={(event) => {
              onStopPreview()
              setIncludeMusic(event.target.checked)
            }}
          />
          {t("extensions:moodPresets.music")}
        </label>
        {onChangeBackground && (
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={includeBackground}
              className="accent-primary"
              data-testid="mood-include-background"
              onChange={(event) => setIncludeBackground(event.target.checked)}
            />
            {t("extensions:moodPresets.background")}
          </label>
        )}
      </div>
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          size="sm"
          className="bg-accent text-accent-foreground min-h-10"
          disabled={!includeMusic}
          aria-label={t(
            playing
              ? "extensions:moodPresets.stop"
              : "extensions:moodPresets.listen",
            { name },
          )}
          data-testid="mood-preview-audio"
          onClick={() => onPreview(previewKey, moodPreview(selected))}
        >
          {playing ? (
            <Square className="size-4" />
          ) : (
            <Play className="size-4" />
          )}
          {t(
            playing
              ? "extensions:moodPresets.stop"
              : "extensions:moodPresets.listen",
            { name },
          )}
        </Button>
        <Button
          type="button"
          size="sm"
          disabled={!canApply}
          onClick={apply}
          data-testid="mood-apply"
        >
          {t("extensions:moodPresets.apply")}
        </Button>
        <Button
          type="button"
          size="sm"
          disabled={!canApply}
          onClick={reset}
          data-testid="mood-reset"
        >
          <RotateCcw className="size-4" />
          {t("extensions:moodPresets.reset")}
        </Button>
      </div>
      <p className="text-muted-foreground text-xs">
        {t("extensions:moodPresets.overridesKept")}
      </p>
    </fieldset>
  )
}
