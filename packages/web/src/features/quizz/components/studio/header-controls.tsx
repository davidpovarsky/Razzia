import { useQuizzEditor } from "@razzia/web/features/quizz/contexts/quizz-editor-context"
import NativeButton from "@razzia/web/components/Button"
import type { TimelineItemKind } from "@razzia/extensions/core"
import {
  getSceneCardPresentation,
  getTimelineKindOptions,
} from "@razzia/extensions/editor"
import { useStudioEditor } from "./studio-editor-context"
import {
  StudioHistoryControls,
  useStudioHistoryShortcuts,
} from "./studio-history-controls"
import AlertDialog from "@razzia/web/components/AlertDialog"
import { useTranslation } from "react-i18next"
import { useLayoutEffect, useRef, useState } from "react"
import { DropdownMenu } from "radix-ui"
import { MoreHorizontal } from "lucide-react"

export function StudioHeaderNavigation({
  disabled = false,
}: {
  disabled?: boolean
}) {
  const { activeTab, setActiveTab } = useStudioEditor()
  useStudioHistoryShortcuts(disabled)
  const { t, i18n } = useTranslation()
  const navigationRef = useRef<HTMLDivElement>(null)
  const [compact, setCompact] = useState(
    () => window.matchMedia("(max-width: 1279px)").matches,
  )
  useLayoutEffect(() => {
    const header = navigationRef.current?.closest<HTMLElement>(
      "[data-testid='studio-header']",
    )

    if (!header) {
      return
    }

    const update = () => setCompact(header.clientWidth < 1280)
    update()
    const observer = new ResizeObserver(update)
    observer.observe(header)
    window.addEventListener("resize", update)

    return () => {
      observer.disconnect()
      window.removeEventListener("resize", update)
    }
  }, [])
  const tabs = [
    ["questions", t("extensions:studio.tabs.questions", "Questions")],
    ["design", t("Design", { ns: "tadazzSite" })],
    ["settings", t("Game settings", { ns: "tadazzSite" })],
    ["participants", t("extensions:studio.tabs.participants", "Participants")],
    ["launch", t("extensions:studio.tabs.launch", "Launch")],
  ] as const
  const button = ([tab, label]: (typeof tabs)[number]) => (
    <NativeButton
      key={tab}
      size="sm"
      type="button"
      data-testid={`studio-tab-${tab}`}
      aria-pressed={activeTab === tab}
      aria-controls="studio-content"
      onClick={() => setActiveTab(tab)}
      className="studio-main-tab ux-editor-secondary"
    >
      {label}
    </NativeButton>
  )

  return (
    <div ref={navigationRef} className="studio-header-navigation">
      <nav className="studio-main-nav" aria-label="Studio">
        {compact ? (
          <>
            <DropdownMenu.Root dir={i18n.dir()}>
              <DropdownMenu.Trigger asChild>
                <NativeButton
                  type="button"
                  className="studio-header-more ux-editor-secondary"
                  data-testid="studio-navigation-menu"
                  aria-label={
                    i18n.dir() === "rtl"
                      ? "ניווט ופעולות נוספות"
                      : "Navigation and more actions"
                  }
                >
                  <MoreHorizontal size={18} aria-hidden="true" />
                  <span>{i18n.dir() === "rtl" ? "עוד" : "More"}</span>
                </NativeButton>
              </DropdownMenu.Trigger>
              <DropdownMenu.Portal>
                <DropdownMenu.Content
                  className="studio-header-menu"
                  sideOffset={6}
                  collisionPadding={12}
                  align="start"
                >
                  {tabs.slice(0, 3).map((tab) => (
                    <DropdownMenu.Item key={tab[0]} asChild>
                      {button(tab)}
                    </DropdownMenu.Item>
                  ))}
                  <DropdownMenu.Separator className="studio-header-menu-separator" />
                  <div className="studio-header-history">
                    <StudioHistoryControls disabled={disabled} menu />
                  </div>
                </DropdownMenu.Content>
              </DropdownMenu.Portal>
            </DropdownMenu.Root>
            {tabs.slice(3).map(button)}
          </>
        ) : (
          tabs.map(button)
        )}
      </nav>
      {!compact && (
        <div className="studio-header-history">
          <StudioHistoryControls disabled={disabled} />
        </div>
      )}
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
  const { t, i18n } = useTranslation()
  const selectedScene =
    selectedTimelineItem && selectedTimelineItem.kind !== "question"
      ? scenes[selectedTimelineItem.sceneId]
      : undefined
  const selectedPresentation = selectedScene
    ? getSceneCardPresentation(selectedScene.kind, selectedScene)
    : undefined
  const timelineKinds = getTimelineKindOptions(t).map((item) => {
    let { label } = item

    if (item.value === selectedKind && selectedPresentation) {
      label = t(selectedPresentation.labelKey)
    } else if (item.value === "quiz") {
      label = t("Quiz question", { ns: "tadazzSite" })
    } else if (item.value === "survey") {
      label = t("Poll", { ns: "tadazzSite" })
    }

    return { ...item, label }
  })

  if (
    activeTab !== "questions" ||
    extrasStatus !== "ready" ||
    !selectedTimelineItem
  ) {
    return null
  }

  const label = i18n.dir() === "rtl" ? "סוג מסך" : "Screen type"

  return (
    <label
      data-testid="studio-card-type-bar"
      data-embedded={embedded}
      className="studio-card-type-field"
    >
      <span>{label}</span>
      <select
        className="studio-card-type-select"
        data-testid="studio-card-type-select"
        aria-label={label}
        value={selectedKind}
        onChange={(event) =>
          changeSelectedCardKind(event.target.value as TimelineItemKind)
        }
      >
        {timelineKinds.map((item) => (
          <option key={item.value} value={item.value}>
            {item.label}
          </option>
        ))}
      </select>
    </label>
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
