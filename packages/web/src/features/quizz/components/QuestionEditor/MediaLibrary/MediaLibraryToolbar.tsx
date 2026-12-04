import { MEDIA_TYPES } from "@razzia/common/constants"
import type { UploadedMediaType } from "@razzia/common/types/game"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@razzia/web/components/Select"
import ToggleGroup from "@razzia/web/components/ToggleGroup"
import { getMediaUploadAccept as getUploadAccept } from "@razzia/extensions/core"
import { LayoutGrid, List, Search, Upload } from "lucide-react"
import type { ChangeEvent } from "react"
import { useTranslation } from "react-i18next"
import { categorySupportsType, type MediaCategory } from "./media-library-model"

export type MediaFilter = "all" | UploadedMediaType

export type MediaView = "grid" | "list"

const VIEWS = [
  { value: "grid", icon: LayoutGrid, labelKey: "quizz:media.view.grid" },
  { value: "list", icon: List, labelKey: "quizz:media.view.list" },
] as const
const FILTERS: Array<{ value: MediaFilter; labelKey: string }> = [
  { value: "all", labelKey: "quizz:media.filter.all" },
  { value: MEDIA_TYPES.IMAGE, labelKey: "quizz:question.media.image" },
  { value: MEDIA_TYPES.AUDIO, labelKey: "quizz:question.media.audio" },
  { value: MEDIA_TYPES.VIDEO, labelKey: "quizz:question.media.video" },
]
interface Props {
  search: string
  onSearchChange: (search: string) => void
  filter: MediaFilter
  onFilterChange: (filter: MediaFilter) => void
  category: "all" | MediaCategory
  onCategoryChange: (category: "all" | MediaCategory) => void
  mood: string
  onMoodChange: (mood: string) => void
  moods: string[]
  tag: string
  onTagChange: (tag: string) => void
  tags: string[]
  view: MediaView
  onViewChange: (view: MediaView) => void
  onUpload: (files: File[]) => void
  acceptType?: "image" | "video" | "audio" | "all"
}
const MediaLibraryToolbar = (props: Props) => {
  const {
    search,
    onSearchChange,
    filter,
    onFilterChange,
    category,
    onCategoryChange,
    mood,
    onMoodChange,
    moods,
    tag,
    onTagChange,
    tags,
    view,
    onViewChange,
    onUpload,
    acceptType,
  } = props
  const { t } = useTranslation()
  const isTypeLocked = Boolean(acceptType && acceptType !== "all")
  const handleUpload = (event: ChangeEvent<HTMLInputElement>) => {
    onUpload(Array.from(event.target.files ?? []))
    event.target.value = ""
  }

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-40 flex-1">
          <Search
            className="text-muted-foreground pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2"
            aria-hidden
          />
          <input
            type="search"
            dir="auto"
            aria-label={t("quizz:media.search")}
            value={search}
            onChange={(event) => onSearchChange(event.target.value)}
            placeholder={t("quizz:media.search")}
            className="focus:border-primary border-accent text-foreground h-10 w-full rounded-lg border-2 ps-9 pe-3 text-sm font-semibold focus:outline-none"
          />
        </div>
        {!isTypeLocked && (
          <Select
            value={filter}
            onValueChange={(value) => onFilterChange(value as MediaFilter)}
          >
            <SelectTrigger
              aria-label={t("quizz:media.filterByType")}
              className="h-10 w-36"
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {FILTERS.map(({ value, labelKey }) => (
                <SelectItem key={value} value={value}>
                  {t(labelKey)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}
        <ToggleGroup
          iconOnly
          value={view}
          onChange={onViewChange}
          items={VIEWS.map(({ value, icon, labelKey }) => ({
            value,
            icon,
            label: t(labelKey),
          }))}
        />
        <label className="bg-primary focus-within:ring-primary text-primary-foreground flex h-10 cursor-pointer items-center gap-1.5 rounded-lg px-3 text-sm font-semibold focus-within:ring-2 focus-within:ring-offset-2 hover:brightness-[1.05] active:brightness-[0.95]">
          <Upload className="size-4" aria-hidden />
          {t("quizz:media.upload")}
          <input
            type="file"
            multiple
            accept={getUploadAccept(acceptType)}
            className="sr-only"
            aria-label={t("quizz:media.upload")}
            onChange={handleUpload}
          />
        </label>
      </div>
      <div className="flex flex-wrap gap-2">
        <Select
          value={category}
          onValueChange={(value) =>
            onCategoryChange(value as "all" | MediaCategory)
          }
        >
          <SelectTrigger
            aria-label={t("extensions:mediaLibrary.category")}
            className="h-9 w-40"
          >
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">
              {t("extensions:mediaLibrary.allCategories")}
            </SelectItem>
            {(["music", "sfx", "background", "other"] as const)
              .filter((value) => categorySupportsType(value, filter))
              .map((value) => (
                <SelectItem key={value} value={value}>
                  {t(`extensions:mediaLibrary.categories.${value}`)}
                </SelectItem>
              ))}
          </SelectContent>
        </Select>
        <Select
          value={mood ? `value:${mood}` : "__all__"}
          onValueChange={(value) =>
            onMoodChange(value === "__all__" ? "" : value.slice(6))
          }
        >
          <SelectTrigger
            aria-label={t("extensions:mediaLibrary.mood")}
            className="h-9 w-36"
          >
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="__all__">
              {t("extensions:mediaLibrary.allMoods")}
            </SelectItem>
            {moods.map((value) => (
              <SelectItem key={value} value={`value:${value}`}>
                {value}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select
          value={tag ? `value:${tag}` : "__all__"}
          onValueChange={(value) =>
            onTagChange(value === "__all__" ? "" : value.slice(6))
          }
        >
          <SelectTrigger
            aria-label={t("extensions:mediaLibrary.tags")}
            className="h-9 w-36"
          >
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="__all__">
              {t("extensions:mediaLibrary.allTags")}
            </SelectItem>
            {tags.map((value) => (
              <SelectItem key={value} value={`value:${value}`}>
                {value}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
    </div>
  )
}

export default MediaLibraryToolbar
