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
const MediaCard = ({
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
      className={clsx("group relative rounded-xl", disabled && "opacity-60")}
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
        className="focus-visible:ring-primary w-full overflow-hidden rounded-xl text-start ring-2 ring-transparent transition focus-visible:outline-none disabled:cursor-not-allowed"
      >
        <div className="relative aspect-square overflow-hidden rounded-xl">
          <MediaThumbnail media={media} />
          <div className="absolute inset-0 flex items-center justify-center bg-black/40 opacity-0 transition group-hover:opacity-100">
            <span className="rounded-lg bg-white px-3 py-1.5 text-sm font-semibold text-black shadow">
              {t("quizz:media.use")}
            </span>
          </div>
        </div>
        <p className="text-foreground mt-1.5 truncate px-0.5 text-sm font-semibold">
          {media.label}
        </p>
        <MediaMetadata item={media} />
        {disabled && (
          <p className="text-muted-foreground mt-1 text-xs">
            {t("extensions:mediaLibrary.unavailableForField")}
          </p>
        )}
      </button>
      <div className="absolute start-2 top-2">
        <MediaPreviewButton
          item={media}
          active={previewActive}
          disabled={disabled}
          onPreview={onPreview}
        />
      </div>
      {onDelete && (
        <MediaDeleteButton
          media={media}
          onDelete={onDelete}
          className="bg-background absolute end-2 top-2 shadow-md focus-visible:opacity-100 pointer-fine:opacity-0 pointer-fine:group-hover:opacity-100"
        />
      )}
    </div>
  )
}

export default MediaCard
