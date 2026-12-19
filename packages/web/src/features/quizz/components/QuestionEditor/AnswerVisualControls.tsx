import type { AnswerDisplay, AnswerVisual } from "@razzia/extensions/core"
import Button from "@razzia/web/components/Button"
import ToggleGroup from "@razzia/web/components/ToggleGroup"
import { Image as ImageIcon, Trash2 } from "lucide-react"
import { useId } from "react"
import { useTranslation } from "react-i18next"

interface Props {
  i: number
  fallbackAlt: string
  visual?: AnswerVisual
  handleDisplayModeChange: (index: number, mode: AnswerDisplay) => void
  openAnswerMedia: (index: number) => void
  handleRemoveAnswerImage: (index: number) => void
  handleAltChange: (index: number, alt: string) => void
}

export function AnswerVisualControls({
  i,
  fallbackAlt,
  visual,
  handleDisplayModeChange,
  openAnswerMedia,
  handleRemoveAnswerImage,
  handleAltChange,
}: Props) {
  const { t, i18n } = useTranslation()
  const altId = useId()
  const displayMode: AnswerDisplay = visual?.display ?? "text"
  const hasImage = Boolean(visual?.url)

  return (
    <div
      data-testid={`answer-visual-controls-${i}`}
      className="flex min-w-0 flex-col gap-2 border-t border-current/20 pt-2 text-xs text-inherit"
    >
      <div data-testid={`answer-display-mode-${i}`}>
        <ToggleGroup
          aria-label={`${t("extensions:visuals.displayMode")}: ${t("extensions:visuals.optionLabel", { index: i + 1 })}`}
          dir={i18n.dir()}
          value={displayMode}
          onChange={(mode) => handleDisplayModeChange(i, mode)}
          items={(
            [
              ["text", "displayText"],
              ["image", "displayImage"],
              ["both", "displayBoth"],
            ] as const
          ).map(([value, key]) => ({
            value,
            label: t(`extensions:visuals.${key}`),
          }))}
          itemMetadata={(mode) => ({
            "data-testid": `answer-mode-${i}-${mode}`,
          })}
          className="studio-answer-mode"
        />
      </div>

      {(displayMode !== "text" || hasImage) && (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              size="sm"
              type="button"
              data-testid={`answer-pick-image-${i}`}
              onClick={() => openAnswerMedia(i)}
              className="bg-background text-foreground hover:bg-muted min-w-0 flex-1 px-2.5 py-1.5 text-xs"
            >
              <ImageIcon className="size-4 shrink-0" aria-hidden="true" />
              {hasImage
                ? t("extensions:visuals.replaceMedia")
                : t("extensions:visuals.chooseMedia")}
            </Button>
            {hasImage && (
              <Button
                size="sm"
                type="button"
                data-testid={`answer-remove-image-${i}`}
                onClick={() => handleRemoveAnswerImage(i)}
                aria-label={t("extensions:visuals.removeMedia")}
                title={t("extensions:visuals.removeMedia")}
                className="bg-background text-foreground flex size-8 shrink-0 items-center justify-center p-1.5 hover:bg-red-100 hover:text-red-800"
              >
                <Trash2 className="size-4" aria-hidden="true" />
              </Button>
            )}
          </div>
          {displayMode !== "text" && visual?.url && (
            <div className="flex min-w-0 items-start gap-2.5 rounded-lg bg-black/20 p-2">
              <img
                src={visual.url}
                alt={visual.alt || fallbackAlt}
                data-testid={`answer-image-preview-${i}`}
                className="size-14 shrink-0 rounded-lg bg-black/30 object-contain"
              />
              <div className="flex min-w-0 flex-1 flex-col gap-1">
                <label htmlFor={altId} className="font-semibold">
                  {t("extensions:visuals.altText")}
                </label>
                <input
                  id={altId}
                  type="text"
                  dir="auto"
                  data-testid={`answer-alt-input-${i}`}
                  value={visual.alt}
                  onChange={(event) => handleAltChange(i, event.target.value)}
                  onBlur={(event) => {
                    if (!event.target.value.trim()) {
                      handleAltChange(i, fallbackAlt)
                    }
                  }}
                  placeholder={t("extensions:visuals.altPlaceholder")}
                  className="bg-background text-foreground placeholder:text-muted-foreground focus-visible:ring-primary w-full min-w-0 rounded-md px-2 py-1 text-xs font-medium outline-none focus-visible:ring-2"
                />
              </div>
            </div>
          )}
        </>
      )}
    </div>
  )
}
