import { useQuizzEditor } from "@razzia/web/features/quizz/contexts/quizz-editor-context"
import NativeButton from "@razzia/web/components/Button"
import type { TimelineItemKind } from "@razzia/extensions/core"
import {
  getSceneCardPresentation,
  getTimelineKindOptions,
  SCENE_CARD_ICONS,
} from "@razzia/extensions/editor"
import { useStudioEditor } from "./studio-editor-context"
import {
  EditorEditingModeControl,
  useEditorEditingMode,
} from "./editor-editing-mode"
import ToggleGroup from "./GroupedToggleGroup"
import AlertDialog from "@razzia/web/components/AlertDialog"
import clsx from "clsx"
import { Palette, Settings } from "lucide-react"
import { useTranslation } from "react-i18next"

export function StudioHeaderNavigation() {
  const { activeTab, setActiveTab } = useStudioEditor()
  const { t } = useTranslation()

  return (
    <div className="order-3 flex w-full min-w-0 flex-wrap items-center gap-2 sm:order-none sm:w-auto">
      <div className="editor-screen-tabs bg-accent/80 order-3 grid w-full max-w-full shrink-0 grid-cols-3 items-center gap-0.5 rounded-full p-0.5 sm:order-none sm:flex sm:h-8 sm:w-auto sm:gap-0">
        <NativeButton
          size="sm"
          type="button"
          data-testid="studio-tab-questions"
          aria-pressed={activeTab === "questions"}
          aria-controls="studio-content"
          onClick={() => setActiveTab("questions")}
          className={clsx(
            "flex h-8 min-w-0 items-center justify-center gap-1 rounded-full bg-transparent px-2.5 text-xs font-semibold transition-colors sm:h-full sm:shrink-0 sm:gap-1.5 sm:px-3",
            activeTab === "questions"
              ? "bg-background text-foreground shadow-xs"
              : "text-muted-foreground hover:text-foreground",
          )}
        >
          {t("extensions:studio.tabs.questions", "Questions")}
        </NativeButton>
        <NativeButton
          size="sm"
          type="button"
          data-testid="studio-tab-design"
          aria-pressed={activeTab === "design"}
          aria-controls="studio-content"
          onClick={() => setActiveTab("design")}
          className={clsx(
            "h-8 rounded-full px-3 text-xs",
            activeTab === "design"
              ? "bg-background text-foreground"
              : "text-muted-foreground bg-transparent",
          )}
        >
          <Palette className="size-3.5" />
          {t("Design", { ns: "tadazzSite" })}
        </NativeButton>
        <NativeButton
          size="sm"
          type="button"
          data-testid="studio-tab-settings"
          aria-pressed={activeTab === "settings"}
          aria-controls="studio-content"
          onClick={() => setActiveTab("settings")}
          className={clsx(
            "flex h-8 min-w-0 items-center justify-center gap-1 rounded-full bg-transparent px-2.5 text-xs font-semibold transition-colors sm:h-full sm:shrink-0 sm:gap-1.5 sm:px-3",
            activeTab === "settings"
              ? "bg-background text-foreground shadow-xs"
              : "text-muted-foreground hover:text-foreground",
          )}
        >
          <Settings className="size-3.5" />
          {t("Game settings", { ns: "tadazzSite" })}
        </NativeButton>
      </div>
      {activeTab === "questions" && <EditorEditingModeControl />}
    </div>
  )
}

export function StudioCardKindBar({
  embedded = false,
}: {
  embedded?: boolean
}) {
  const { extrasStatus } = useQuizzEditor()
  const {
    activeTab,
    selectedKind,
    selectedTimelineItem,
    changeSelectedCardKind,
    scenes,
  } = useStudioEditor()
  const { t } = useTranslation()
  const { advanced } = useEditorEditingMode()
  const selectedScene =
    selectedTimelineItem && selectedTimelineItem.kind !== "question"
      ? scenes[selectedTimelineItem.sceneId]
      : undefined
  const selectedPresentation = selectedScene
    ? getSceneCardPresentation(selectedScene.kind, selectedScene)
    : undefined
  const timelineKinds = getTimelineKindOptions(t)
    .map((item) =>
      item.value === selectedKind && selectedPresentation
        ? {
            ...item,
            label: t(selectedPresentation.labelKey),
            icon: SCENE_CARD_ICONS[selectedPresentation.icon],
          }
        : item,
    )
    .map((item) =>
      item.value === "quiz"
        ? { ...item, label: t("Quiz question", { ns: "tadazzSite" }) }
        : item.value === "survey"
          ? { ...item, label: t("Poll", { ns: "tadazzSite" }) }
          : item,
    )
    .filter(
      (item) =>
        advanced ||
        selectedTimelineItem?.kind !== "question" ||
        item.value === "quiz" ||
        item.value === "survey",
    )

  return (
    <>
      {" "}
      {activeTab === "questions" &&
        extrasStatus === "ready" &&
        selectedTimelineItem && (
          <div
            data-testid="studio-card-type-bar"
            data-embedded={embedded}
            className="bg-muted/30 border-border/40 flex h-11 w-full items-center justify-between border-t px-4"
          >
            <div className="min-w-0 flex-1 scrollbar-none overflow-x-auto py-1">
              <ToggleGroup
                className="w-max"
                value={selectedKind}
                onChange={(next) =>
                  changeSelectedCardKind(next as TimelineItemKind)
                }
                items={timelineKinds}
              />
            </div>

            <div
              className={clsx(
                "text-muted-foreground hidden shrink-0 items-center gap-1.5 ps-3 text-xs",
                !embedded && "sm:flex",
              )}
            >
              <span className="font-medium">
                {t("Screen type", { ns: "tadazzSite" })}:
              </span>
              <span className="text-foreground font-semibold capitalize">
                {
                  timelineKinds.find((item) => item.value === selectedKind)
                    ?.label
                }
              </span>
            </div>
          </div>
        )}
    </>
  )
}

export function StudioConversionDialog() {
  const {
    pendingConversion,
    confirmPendingConversion,
    cancelPendingConversion,
  } = useStudioEditor()
  const { t } = useTranslation()

  return (
    <AlertDialog
      open={Boolean(pendingConversion)}
      onOpenChange={(open: boolean) => {
        if (!open) {
          cancelPendingConversion()
        }
      }}
      title={t(
        "extensions:timeline.deleteConfirmTitle",
        "Convert Question to Scene?",
      )}
      description={t(
        "extensions:timeline.deleteConfirmDesc",
        "Converting this question will replace its question content with the selected scene. This cannot be undone automatically.",
      )}
      confirmLabel={t("extensions:studio.convert.confirm", "Convert to Scene")}
      onConfirm={confirmPendingConversion}
    />
  )
}
