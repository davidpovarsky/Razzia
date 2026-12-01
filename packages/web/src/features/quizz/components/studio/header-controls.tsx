import { useQuizzEditor } from "@razzia/web/features/quizz/contexts/quizz-editor-context"
import NativeButton from "@razzia/web/components/Button"
import type { TimelineItemKind } from "@razzia/extensions/core"
import {
  getSceneCardPresentation,
  getTimelineKindOptions,
  SCENE_CARD_ICONS,
} from "@razzia/extensions/editor"
import { useStudioEditor } from "./studio-editor-context"
import { useEditorEditingMode } from "./editor-editing-mode"
import ToggleGroup from "./GroupedToggleGroup"
import AlertDialog from "@razzia/web/components/AlertDialog"
import { useTranslation } from "react-i18next"

export function StudioHeaderNavigation() {
  const { activeTab, setActiveTab } = useStudioEditor()
  const { t } = useTranslation()

  const tabs = [
    ["questions", t("extensions:studio.tabs.questions", "Questions")],
    ["design", t("Design", { ns: "tadazzSite" })],
    ["settings", t("Game settings", { ns: "tadazzSite" })],
    ["participants", t("extensions:studio.tabs.participants", "Participants")],
    ["launch", t("extensions:studio.tabs.launch", "Launch")],
  ] as const

  return (
    <nav className="studio-main-nav" aria-label="Studio">
      {tabs.map(([tab, label]) => (
        <NativeButton
          key={tab}
          size="sm"
          type="button"
          data-testid={"studio-tab-" + tab}
          aria-pressed={activeTab === tab}
          aria-controls="studio-content"
          onClick={() => setActiveTab(tab)}
          className="studio-main-tab ux-editor-secondary"
        >
          {label}
        </NativeButton>
      ))}
    </nav>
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
                className={
                  selectedTimelineItem.kind === "question" && !advanced
                    ? "studio-kind-segments w-full"
                    : "w-max"
                }
                value={selectedKind}
                onChange={(next) =>
                  changeSelectedCardKind(next as TimelineItemKind)
                }
                items={timelineKinds}
              />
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
