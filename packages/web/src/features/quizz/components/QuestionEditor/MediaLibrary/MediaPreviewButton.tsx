import { Eye, Pause, Play } from "lucide-react"
import { useTranslation } from "react-i18next"
import NativeButton from "@razzia/web/components/Button"
import type { MediaLibraryItem } from "./media-library-model"

export function MediaPreviewButton({
  item,
  active,
  disabled,
  onPreview,
}: {
  item: MediaLibraryItem
  active: boolean
  disabled?: boolean
  onPreview: () => void
}) {
  const { t } = useTranslation()
  const AudioIcon = active ? Pause : Play
  const Icon = item.type === "audio" ? AudioIcon : Eye

  return (
    <NativeButton
      type="button"
      size="sm"
      data-testid={
        item.builtIn && item.type === "audio"
          ? `builtin-sound-preview-${item.name}`
          : `media-preview-${item.name}`
      }
      disabled={disabled}
      aria-label={t(
        active
          ? "extensions:mediaLibrary.pauseItem"
          : "extensions:mediaLibrary.previewItem",
        { name: item.label },
      )}
      onClick={onPreview}
      className="bg-background text-foreground flex size-9 shrink-0 items-center justify-center rounded-lg shadow-sm"
    >
      <Icon className="size-4" aria-hidden />
    </NativeButton>
  )
}
