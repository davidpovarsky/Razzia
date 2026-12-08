import { useTranslation } from "react-i18next"
import type { MediaLibraryItem } from "./media-library-model"

export const formatPreviewClock = (seconds: number) => {
  const whole = Math.max(0, Math.floor(Number.isFinite(seconds) ? seconds : 0))

  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, "0")}`
}

export function MediaMetadata({ item }: { item: MediaLibraryItem }) {
  const { t, i18n } = useTranslation()
  const duration = item.library.durationSeconds
  let durationLabel = t("extensions:mediaLibrary.durationUnknown")

  if (duration !== undefined) {
    durationLabel =
      duration >= 60
        ? formatPreviewClock(duration)
        : t("extensions:mediaLibrary.seconds", {
            value: new Intl.NumberFormat(i18n.resolvedLanguage, {
              maximumFractionDigits: 2,
            }).format(duration),
          })
  }

  return (
    <div className="text-muted-foreground flex flex-wrap gap-x-2 gap-y-1 text-xs">
      <span>{t(`quizz:question.media.${item.type}`)}</span>
      {item.categories.map((category) => (
        <span key={category}>
          {t(`extensions:mediaLibrary.categories.${category}`)}
        </span>
      ))}
      {(item.type === "audio" || item.type === "video") && (
        <span data-testid="media-duration">{durationLabel}</span>
      )}
      {item.library.loop !== undefined && (
        <span data-testid="media-loop">
          {t(
            item.library.loop
              ? "extensions:mediaLibrary.loop"
              : "extensions:mediaLibrary.oneShot",
          )}
        </span>
      )}
      {item.library.seamlessLoop === true && (
        <span
          data-testid="media-seamless-loop"
          title={t("extensions:mediaLibrary.seamlessAuthorHint")}
        >
          {t("extensions:mediaLibrary.seamless")}
        </span>
      )}
      {item.library.mood && <span>{item.library.mood}</span>}
    </div>
  )
}
