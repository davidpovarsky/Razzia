import MediaDeleteButton from "@razzia/web/features/quizz/components/QuestionEditor/MediaLibrary/MediaDeleteButton"
import MediaThumbnail from "@razzia/web/features/quizz/components/QuestionEditor/MediaLibrary/MediaThumbnail"
import { useTranslation } from "react-i18next"
import clsx from "clsx"
import { MediaMetadata } from "./MediaMetadata"
import { MediaPreviewButton } from "./MediaPreviewButton"
import type { MediaLibraryItem } from "./media-library-model"

interface Props {
  media: MediaLibraryItem
  onSelect: () => void
  onDelete?: () => void
  onPreview: () => void
  previewActive: boolean
  disabled?: boolean
}
const MediaRow = ({
  media,
  onSelect,
  onDelete,
  onPreview,
  previewActive,
  disabled,
}: Props) => {
  const { t } = useTranslation()

  return (
    <div
      className={clsx(
        "hover:bg-accent/50 flex items-center gap-2 rounded-lg pe-2 transition",
        disabled && "opacity-60",
      )}
      data-media-item={media.url}
    >
      <button
        type="button"
        onClick={onSelect}
        disabled={disabled}
        data-testid={
          media.builtIn && media.type === "audio"
            ? `builtin-sound-select-${media.name}`
            : `media-select-${media.name}`
        }
        title={
          disabled
            ? t("extensions:mediaLibrary.unavailableForField")
            : media.label
        }
        className="focus-visible:ring-primary flex min-w-0 flex-1 items-center gap-3 rounded-lg p-1.5 text-start ring-2 ring-transparent focus-visible:outline-none disabled:cursor-not-allowed"
      >
        <div className="relative size-12 shrink-0 overflow-hidden rounded-md">
          <MediaThumbnail media={media} size="sm" />
        </div>
        <div className="min-w-0 flex-1">
          <p className="text-foreground truncate text-sm font-semibold">
            {media.label}
          </p>
          <MediaMetadata item={media} />
          {disabled && (
            <p className="text-muted-foreground text-xs">
              {t("extensions:mediaLibrary.unavailableForField")}
            </p>
          )}
        </div>
      </button>
      <MediaPreviewButton
        item={media}
        active={previewActive}
        disabled={disabled}
        onPreview={onPreview}
      />
      {onDelete && <MediaDeleteButton media={media} onDelete={onDelete} />}
    </div>
  )
}

export default MediaRow
