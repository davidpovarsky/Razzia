import NativeButton from "@razzia/web/components/Button"
import type { UploadedMedia } from "@razzia/common/types/game"
import clsx from "clsx"
import { AlertTriangle } from "lucide-react"
import { useTranslation } from "react-i18next"

export type MediaScopeTab = "all" | "show" | "builtin"

export function MediaLibraryScopeTabs({
  scopeTab,
  setScopeTab,
  showBuiltInTab,
}: {
  scopeTab: MediaScopeTab
  setScopeTab: (tab: MediaScopeTab) => void
  showBuiltInTab: boolean
}) {
  const { t } = useTranslation()

  return (
    <div
      data-testid="media-library-scope-tabs"
      className="flex flex-wrap items-center gap-1.5"
    >
      <NativeButton
        size="sm"
        type="button"
        data-testid="media-scope-all"
        onClick={() => setScopeTab("all")}
        aria-pressed={scopeTab === "all"}
        className={clsx(
          "rounded-lg px-3 py-1.5 text-xs font-semibold transition",
          scopeTab === "all"
            ? "bg-primary text-primary-foreground shadow-xs"
            : "bg-muted text-muted-foreground hover:text-foreground",
        )}
      >
        {t("extensions:mediaLibrary.allUploaded", {
          defaultValue: "All Uploaded",
        })}
      </NativeButton>
      <NativeButton
        size="sm"
        type="button"
        data-testid="media-scope-show"
        data-tab="in-show"
        onClick={() => setScopeTab("show")}
        aria-pressed={scopeTab === "show"}
        className={clsx(
          "rounded-lg px-3 py-1.5 text-xs font-semibold transition",
          scopeTab === "show"
            ? "bg-primary text-primary-foreground shadow-xs"
            : "bg-muted text-muted-foreground hover:text-foreground",
        )}
      >
        {t("extensions:mediaLibrary.inThisShow", {
          defaultValue: "In This Show",
        })}
      </NativeButton>
      {showBuiltInTab && (
        <NativeButton
          size="sm"
          type="button"
          data-testid="media-scope-builtin"
          data-tab="builtin-sounds"
          onClick={() => setScopeTab("builtin")}
          aria-pressed={scopeTab === "builtin"}
          className={clsx(
            "rounded-lg px-3 py-1.5 text-xs font-semibold transition",
            scopeTab === "builtin"
              ? "bg-primary text-primary-foreground shadow-xs"
              : "bg-muted text-muted-foreground hover:text-foreground",
          )}
        >
          {t("extensions:mediaLibrary.builtInMedia", {
            defaultValue: "Built-in Media",
          })}
        </NativeButton>
      )}
    </div>
  )
}

export function MediaDeleteBanner({
  pendingForceDeleteItem,
  onCancel,
  handleConfirmForceDelete,
}: {
  pendingForceDeleteItem: UploadedMedia | null
  onCancel: () => void
  handleConfirmForceDelete: () => void
}) {
  const { t } = useTranslation()

  if (!pendingForceDeleteItem) {
    return null
  }

  return (
    <div
      data-testid="media-delete-in-use-banner"
      className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#b0c600]/40 bg-[#e5ff37]/10 px-3 py-2.5 text-xs"
    >
      <div className="flex items-center gap-2 text-[#536100] dark:text-[#e5ff37]">
        <AlertTriangle className="size-4 shrink-0 text-[#536100]" />
        <span className="font-medium">
          {t("extensions:mediaLibrary.inUseWarning", {
            name: pendingForceDeleteItem.name,
            defaultValue: `"${pendingForceDeleteItem.name}" is currently used by one or more cards or shows. Detach it from all cards and delete permanently?`,
          })}
        </span>
      </div>
      <div className="flex items-center gap-2">
        <NativeButton
          size="sm"
          type="button"
          onClick={() => onCancel()}
          className="bg-muted text-foreground hover:bg-muted/80 rounded-md px-2.5 py-1 font-semibold"
        >
          {t("common:cancel", { defaultValue: "Cancel" })}
        </NativeButton>
        <NativeButton
          size="sm"
          type="button"
          data-testid="media-confirm-force-delete"
          onClick={handleConfirmForceDelete}
          className="rounded-md bg-red-600 px-2.5 py-1 font-semibold text-white hover:bg-red-700"
        >
          {t("extensions:mediaLibrary.detachAndDelete", {
            defaultValue: "Detach & Delete",
          })}
        </NativeButton>
      </div>
    </div>
  )
}
