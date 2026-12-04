import {
  MediaLibraryScopeTabs,
  MediaDeleteBanner,
  type MediaScopeTab,
} from "./extension-panels"
import { useMediaLibraryExtensions } from "./use-media-library-extensions"
import { useMediaAudioPreview } from "./use-media-audio-preview"
import { MediaPreviewPanel } from "./MediaPreviewPanel"
import {
  categorySupportsType,
  filterLibraryItems,
  libraryItemDisabled,
  uploadedLibraryItems,
  type MediaCategory,
  type MediaLibraryItem,
} from "./media-library-model"
import type { UploadedMedia } from "@razzia/common/types/game"
import Loader from "@razzia/web/components/Loader"
import MediaCard from "@razzia/web/features/quizz/components/QuestionEditor/MediaLibrary/MediaCard"
import MediaDropOverlay from "@razzia/web/features/quizz/components/QuestionEditor/MediaLibrary/MediaDropOverlay"
import MediaRow from "@razzia/web/features/quizz/components/QuestionEditor/MediaLibrary/MediaRow"
import MediaLibraryEmpty from "@razzia/web/features/quizz/components/QuestionEditor/MediaLibrary/MediaLibraryEmpty"
import MediaLibraryToolbar, {
  type MediaFilter,
  type MediaView,
} from "@razzia/web/features/quizz/components/QuestionEditor/MediaLibrary/MediaLibraryToolbar"
import { useQuizzEditor } from "@razzia/web/features/quizz/contexts/quizz-editor-context"
import { mediaListQuery } from "@razzia/web/features/quizz/queries"
import { useQuery } from "@tanstack/react-query"
import clsx from "clsx"
import { X } from "lucide-react"
import { Dialog } from "radix-ui"
import { type DragEvent, useCallback, useRef, useState } from "react"
import toast from "react-hot-toast"
import { useTranslation } from "react-i18next"

interface Props {
  open: boolean
  onOpenChange: (open: boolean) => void
  onSelect?: (item: UploadedMedia) => void
  acceptType?: "image" | "video" | "audio" | "all"
  allowedBuiltinUrls?: readonly string[]
}
const hasFiles = (event: DragEvent) =>
  event.dataTransfer.types.includes("Files")

type ContentProps = Props & {
  view: MediaView
  onViewChange: (value: MediaView) => void
}

const MediaLibraryContent = ({
  open,
  onOpenChange,
  onSelect,
  acceptType,
  allowedBuiltinUrls,
  view,
  onViewChange,
}: ContentProps) => {
  const returnFocus = useRef<HTMLElement | null>(null)
  const { currentIndex, updateQuestion, extras } = useQuizzEditor()
  const { data, isPending } = useQuery({ ...mediaListQuery(), enabled: open })
  const [search, setSearch] = useState("")
  const [filter, setFilter] = useState<MediaFilter>(
    acceptType && acceptType !== "all" ? acceptType : "all",
  )
  const [category, setCategory] = useState<"all" | MediaCategory>("all")
  const [mood, setMood] = useState("")
  const [tag, setTag] = useState("")
  const [scopeTab, setScopeTab] = useState<MediaScopeTab>("all")
  const [isDragging, setIsDragging] = useState(false)
  const [previewUrl, setPreviewUrl] = useState<string | null>(null)
  const [durations, setDurations] = useState<Partial<Record<string, number>>>(
    {},
  )
  const { t } = useTranslation()
  const {
    BUILT_IN_MEDIA,
    upload,
    pendingCount,
    usedUrlsInShow,
    pendingForceDeleteItem,
    setPendingForceDeleteItem,
    handleUploadedItem,
    handleDelete,
    handleConfirmForceDelete,
  } = useMediaLibraryExtensions(acceptType)
  const measure = useCallback((url: string, duration: number) => {
    if (!Number.isFinite(duration) || duration <= 0 || duration > 86400) {
      return
    }

    setDurations((previous) =>
      previous[url] === duration ? previous : { ...previous, [url]: duration },
    )
  }, [])
  const audio = useMediaAudioPreview(open, measure)

  const withDuration = (item: MediaLibraryItem): MediaLibraryItem =>
    durations[item.url] === undefined
      ? item
      : {
          ...item,
          library: { ...item.library, durationSeconds: durations[item.url] },
        }
  const media = uploadedLibraryItems(
    data?.media ?? [],
    extras?.mediaCatalog,
  ).map(withDuration)
  const builtins = BUILT_IN_MEDIA.map(withDuration)
  const allItems = [
    ...new Map(
      [...builtins, ...media].map((item) => [item.url, item]),
    ).values(),
  ]
  let scopedItems = media

  if (scopeTab === "builtin") {
    scopedItems = builtins
  } else if (scopeTab === "show") {
    scopedItems = allItems.filter((item) => usedUrlsInShow.has(item.url))
  }

  const effectiveFilter: MediaFilter =
    acceptType && acceptType !== "all" ? acceptType : filter
  const visibleMedia = filterLibraryItems(scopedItems, {
    query: search,
    type: effectiveFilter,
    category,
    mood,
    tag,
  })
  const moods = [
    ...new Set(
      scopedItems
        .map((item) => item.library.mood)
        .filter((value): value is string => Boolean(value)),
    ),
  ].sort()
  const tags = [
    ...new Set(scopedItems.flatMap((item) => item.library.tags ?? [])),
  ].sort()
  const previewItem = allItems.find((item) => item.url === previewUrl)
  const disabled = (item: MediaLibraryItem) =>
    libraryItemDisabled(item, acceptType, allowedBuiltinUrls)
  const closePreview = () => {
    audio.stop()
    setPreviewUrl(null)
  }
  const handleSelect = (item: MediaLibraryItem) => () => {
    if (disabled(item)) {
      toast.error(t("extensions:mediaLibrary.unavailableForField"))

      return
    }

    audio.stop()
    void handleUploadedItem(item)

    if (onSelect) {
      onSelect(item)
    } else {
      updateQuestion(currentIndex, {
        media: { type: item.type, url: item.url },
      })
    }

    onOpenChange(false)
  }
  const handlePreview = (item: MediaLibraryItem) => () => {
    if (disabled(item)) {
      return
    }

    setPreviewUrl(item.url)

    if (item.type !== "audio") {
      audio.stop()

      return
    }

    if (
      audio.state.url === item.url &&
      (audio.state.status === "playing" || audio.state.status === "loading")
    ) {
      audio.pause()
    } else {
      void audio.play(item.url, { loop: item.library.loop === true })
    }
  }
  const handleDragOver = (event: DragEvent) => {
    if (!hasFiles(event)) {
      return
    }

    event.preventDefault()
    setIsDragging(true)
  }
  const handleDragLeave = (event: DragEvent) => {
    if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
      setIsDragging(false)
    }
  }
  const handleDrop = (event: DragEvent) => {
    event.preventDefault()
    setIsDragging(false)
    upload(Array.from(event.dataTransfer.files))
  }
  const isLoading = scopeTab !== "builtin" && isPending
  const isEmpty =
    scopeTab === "all" && !isPending && media.length === 0 && pendingCount === 0
  const noResults =
    !isLoading &&
    !isEmpty &&
    visibleMedia.length === 0 &&
    (scopeTab === "builtin" || pendingCount === 0)
  const handleOpenChange = (nextOpen: boolean) => {
    if (!nextOpen) {
      closePreview()
    }

    onOpenChange(nextOpen)
  }

  return (
    <Dialog.Root open={open} onOpenChange={handleOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="data-[state=open]:animate-fade fixed inset-0 z-50 bg-black/40" />
        <Dialog.Content
          aria-describedby={undefined}
          onOpenAutoFocus={() => {
            returnFocus.current =
              document.activeElement instanceof HTMLElement
                ? document.activeElement
                : null
          }}
          onCloseAutoFocus={(event) => {
            const opener = returnFocus.current

            if (opener?.isConnected && !opener.closest("[inert]")) {
              event.preventDefault()
              opener.focus({ preventScroll: true })
            }
          }}
          onDragOver={handleDragOver}
          onDragLeave={handleDragLeave}
          onDrop={handleDrop}
          className="bg-background data-[state=open]:animate-fade fixed top-1/2 left-1/2 z-50 flex h-[85dvh] w-[calc(100%-2rem)] max-w-6xl -translate-x-1/2 -translate-y-1/2 flex-col gap-3 rounded-xl p-4 shadow-xl sm:p-6"
        >
          <div className="flex items-center justify-between gap-4">
            <Dialog.Title className="text-foreground text-lg font-semibold">
              {t("quizz:media.library")}
            </Dialog.Title>
            <Dialog.Close
              aria-label={t("common:close")}
              className="hover:bg-muted text-muted-foreground hover:text-foreground rounded-md p-1"
            >
              <X className="size-5" aria-hidden />
            </Dialog.Close>
          </div>
          <MediaLibraryScopeTabs
            scopeTab={scopeTab}
            setScopeTab={(next) => {
              closePreview()
              setMood("")
              setTag("")
              setScopeTab(next)
            }}
            showBuiltInTab
          />
          <MediaDeleteBanner
            pendingForceDeleteItem={pendingForceDeleteItem}
            onCancel={() => setPendingForceDeleteItem(null)}
            handleConfirmForceDelete={handleConfirmForceDelete}
          />
          <MediaLibraryToolbar
            search={search}
            onSearchChange={setSearch}
            filter={effectiveFilter}
            onFilterChange={(value) => {
              setFilter(value)

              if (!categorySupportsType(category, value)) {
                setCategory("all")
              }
            }}
            category={category}
            onCategoryChange={setCategory}
            mood={mood}
            onMoodChange={setMood}
            moods={moods}
            tag={tag}
            onTagChange={setTag}
            tags={tags}
            view={view}
            onViewChange={onViewChange}
            onUpload={upload}
            acceptType={acceptType}
          />
          <div className="relative flex min-h-0 flex-1 flex-col gap-3 lg:flex-row">
            <div
              className="min-h-24 min-w-0 flex-1 overflow-y-auto p-0.5"
              data-testid="media-library-results"
            >
              {isLoading && (
                <div className="flex h-full items-center justify-center">
                  <Loader className="text-primary size-12" />
                </div>
              )}
              {isEmpty && <MediaLibraryEmpty />}
              {noResults && (
                <p className="text-muted-foreground py-12 text-center">
                  {t("quizz:media.noResults")}
                </p>
              )}
              {!isLoading && (visibleMedia.length > 0 || pendingCount > 0) && (
                <div
                  className={clsx(
                    view === "grid"
                      ? "grid auto-rows-min grid-cols-[repeat(auto-fill,minmax(140px,1fr))] gap-3"
                      : "flex flex-col gap-1",
                  )}
                >
                  {scopeTab !== "builtin" &&
                    Array.from({ length: pendingCount }, (_, index) => (
                      <div
                        key={`pending-${index}`}
                        className={clsx(
                          "bg-accent/60 flex animate-pulse items-center justify-center",
                          view === "grid"
                            ? "aspect-square rounded-xl"
                            : "h-15 rounded-lg",
                        )}
                      >
                        <Loader className="text-primary size-8" />
                      </div>
                    ))}
                  {visibleMedia.map((item) => {
                    const Item = view === "grid" ? MediaCard : MediaRow

                    return (
                      <Item
                        key={item.url}
                        media={item}
                        disabled={disabled(item)}
                        onSelect={handleSelect(item)}
                        onPreview={handlePreview(item)}
                        previewActive={
                          audio.state.url === item.url &&
                          (audio.state.status === "playing" ||
                            audio.state.status === "loading")
                        }
                        onDelete={
                          item.builtIn
                            ? undefined
                            : () => {
                                if (previewUrl === item.url) {
                                  closePreview()
                                }

                                handleDelete(item)()
                              }
                        }
                      />
                    )
                  })}
                </div>
              )}
            </div>
            {previewItem && (
              <MediaPreviewPanel
                key={previewItem.url}
                item={previewItem}
                audio={audio}
                disabled={disabled(previewItem)}
                onClose={closePreview}
                onSelect={handleSelect(previewItem)}
                onMeasure={(duration) => measure(previewItem.url, duration)}
                onSaveMetadata={(library) =>
                  handleUploadedItem({ ...previewItem, library })
                }
              />
            )}
            {isDragging && <MediaDropOverlay />}
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}

const MediaLibrary = (props: Props) => {
  const [view, setView] = useState<MediaView>("grid")

  return props.open ? (
    <MediaLibraryContent {...props} view={view} onViewChange={setView} />
  ) : null
}

export default MediaLibrary
