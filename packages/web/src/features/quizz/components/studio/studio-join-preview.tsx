import { useMemo, useState } from "react"
import { useTranslation } from "react-i18next"
import { compileFullShowPreviewTimeline } from "../../../../../../../extensions/src/core/show-library/full-show-preview-timeline"
import { LiveEditorStagePreview } from "@razzia/extensions/presentation"
import Button from "@razzia/web/components/Button"
import { StudioPreviewAdmission } from "./studio-canvas-editor"
import { useStudioPreviewSource } from "./studio-preview-source"

const sampleSizes = [0, 1, 12, 30, 31, 36, 100]

export function StudioJoinPreview() {
  const { t } = useTranslation()
  const [open, setOpen] = useState(false)

  return (
    <>
      <Button type="button" onClick={() => setOpen(!open)} aria-expanded={open}>
        {open
          ? t("common:close")
          : t("extensions:lobbyJoin.preview", "Preview join")}
      </Button>
      {open && <JoinPreview />}
    </>
  )
}

function JoinPreview() {
  const { t } = useTranslation()
  const {
    source,
    keys,
    locale,
    timeline,
    themeRegistry,
    appearance,
    appearances,
    packageContext,
    admission,
  } = useStudioPreviewSource()
  const [count, setCount] = useState(0)
  const [chapterId, setChapterId] = useState("")
  const [showStrip, setShowStrip] = useState<boolean>()
  const chapters = useMemo(() => {
    if (!source) {
      return []
    }

    try {
      return compileFullShowPreviewTimeline(JSON.parse(JSON.stringify(source)))
    } catch {
      return []
    }
  }, [source])
  const chapter = chapters.find((item) => item.id === chapterId)
  const key = chapter?.authoredKey ?? chapters[0]?.authoredKey ?? keys[0]
  const strip =
    showStrip ?? source?.defaults?.lobby?.showConnectionStrip ?? true

  return (
    <section className="grid gap-2 pt-3">
      <div className="flex flex-wrap items-center gap-2">
        <label className="grid gap-1">
          {t("extensions:lobbyJoin.previewStage", "Stage")}
          <select
            value={chapter?.id ?? ""}
            onChange={(event) => setChapterId(event.currentTarget.value)}
          >
            <option value="">{t("extensions:lobbyJoin.title", "Join")}</option>
            {chapters.map((item) => (
              <option key={item.id} value={item.id}>
                {item.title} ·{" "}
                {t(`extensions:timeline.${item.phase}`, {
                  defaultValue: item.phase,
                })}
              </option>
            ))}
          </select>
        </label>
        <label className="grid gap-1">
          {t("extensions:lobbyJoin.simulatedPlayers", "Simulated players")}
          <select
            value={count}
            onChange={(event) => setCount(Number(event.currentTarget.value))}
          >
            {!sampleSizes.includes(count) && (
              <option value={count}>{count}</option>
            )}
            {sampleSizes.map((size) => (
              <option key={size} value={size}>
                {size}
              </option>
            ))}
          </select>
        </label>
        <Button
          type="button"
          disabled={count === 100}
          onClick={() => setCount(count + 1)}
        >
          {t("extensions:lobbyJoin.simulateJoin", "Simulate join")}
        </Button>
        <Button
          type="button"
          disabled={count === 0}
          onClick={() => setCount(count - 1)}
        >
          {t("extensions:lobbyJoin.simulateLeave", "Simulate leave")}
        </Button>
        <label className="flex items-center gap-2">
          <input
            type="checkbox"
            checked={strip}
            onChange={(event) => setShowStrip(event.currentTarget.checked)}
          />
          {t(
            "extensions:lobbyJoin.showConnectionStrip",
            "Show connection strip",
          )}
        </label>
      </div>
      <div className="aspect-video min-h-0 w-full overflow-hidden rounded-md bg-black">
        <StudioPreviewAdmission admission={admission}>
          {key && (
            <LiveEditorStagePreview
              source={source}
              authoredKey={key}
              phase={chapter?.phase ?? "lobby"}
              locale={locale}
              timeline={timeline}
              themeRegistry={themeRegistry}
              appearance={appearance}
              appearances={appearances}
              packageContext={packageContext}
              lobbyPreview={{ count, showStrip: strip }}
            >
              <p role="status">{t("extensions:themes.previewUnavailable")}</p>
            </LiveEditorStagePreview>
          )}
        </StudioPreviewAdmission>
      </div>
    </section>
  )
}
