import {
  StudioConversionDialog,
  StudioHeaderNavigation,
} from "./studio/header-controls"
import { ArrowLeft, Play, Plus, Save } from "lucide-react"
import { useEffect, useRef } from "react"
import { EditorEditingModeControl } from "./studio/editor-editing-mode"
import { useStudioNextUi } from "./studio/studio-next-ui"
import { useCompositeQuizzSave } from "./studio/use-composite-quizz-save"
import { StudioDraftDialog } from "./studio/studio-draft-dialog"
import { useStudioEditor } from "./studio/studio-editor-context"
import AlertDialog from "@razzia/web/components/AlertDialog"
import Button from "@razzia/web/components/Button"
import FieldError from "@razzia/web/components/forms/FieldError"
import Input from "@razzia/web/components/Input"
import { ConflictDialog } from "@razzia/web/features/quizz/components/ConflictDialog"
import clsx from "clsx"
import { Controller } from "react-hook-form"
import { useTranslation } from "react-i18next"

const QuizzEditorHeader = () => {
  const {
    control,
    hasUnsavedChanges,
    saveFailed,
    isNew,
    isSaving,
    canSave,
    navigationBlocked,
    cancelNavigation,
    confirmNavigation,
    conflict,
    setConflict,
    handleExit,
    handleSave,
    handleReloadConflict,
    handleForceOverwriteConflict,
  } = useCompositeQuizzSave()
  const { storageIssue, setActiveTab, addTimelineCard } = useStudioEditor()
  const { addKind } = useStudioNextUi()
  const headerRef = useRef<HTMLElement>(null)
  const { t } = useTranslation()

  const ux = (key: string) =>
    t(key, { ns: "tadazzSite", keySeparator: false, nsSeparator: false })

  useEffect(() => {
    const root = headerRef.current?.closest<HTMLElement>(".studio-next")
    const viewport = window.visualViewport

    if (!root) {
      return
    }

    const update = () => {
      const height = viewport?.height ?? window.innerHeight
      const pinchZoomed = (viewport?.scale ?? 1) > 1.05

      // A keyboard or a short window must leave a real scrolling edit surface.
      // Pinch zoom keeps the browser's natural viewport and scroll behavior.
      if (!pinchZoomed) {
        root.style.setProperty("--studio-viewport-height", `${height}px`)
      } else {
        root.style.removeProperty("--studio-viewport-height")
      }

      root.dataset.shortViewport = String(
        (pinchZoomed ? window.innerHeight : height) <= 480,
      )
    }
    update()
    viewport?.addEventListener("resize", update)
    window.addEventListener("resize", update)
    window.addEventListener("orientationchange", update)

    return () => {
      viewport?.removeEventListener("resize", update)
      window.removeEventListener("resize", update)
      window.removeEventListener("orientationchange", update)
      root.style.removeProperty("--studio-viewport-height")
      delete root.dataset.shortViewport
    }
  }, [])

  let saveStatus = "Saved"

  if (hasUnsavedChanges || isNew) {
    saveStatus = "Unsaved changes"
  }

  if (saveFailed || conflict) {
    saveStatus = "Save failed. Try again."
  }

  if (isSaving) {
    saveStatus = "Saving…"
  }

  return (
    <header
      ref={headerRef}
      data-testid="studio-header"
      aria-busy={isSaving}
      className="ux-editor-header bg-background border-border z-20 flex w-full max-w-full flex-col border-b shadow-sm"
    >
      <div className="editor-primary-row studio-main-toolbar">
        <Button
          type="button"
          className="ux-editor-secondary studio-header-exit"
          aria-label={ux("Back to my games")}
          title={ux("Back to my games")}
          onClick={handleExit}
          data-testid="editor-exit-btn"
        >
          <ArrowLeft size={16} className="rtl:rotate-180" aria-hidden="true" />
          <span className="sr-only">{ux("Back to my games")}</span>
        </Button>
        {/* Title input */}
        <div className="studio-next-document-title flex min-w-0 items-center">
          <Controller
            control={control}
            name="subject"
            render={({ field, fieldState }) => (
              <div className="flex min-w-0 items-center gap-2 sm:gap-4">
                <Input
                  {...field}
                  variant="sm"
                  id="game-title"
                  aria-label={ux("Game title")}
                  autoFocus={window.location.hash === "#title"}
                  dir="auto"
                  disabled={isSaving || !canSave}
                  aria-invalid={fieldState.invalid}
                  aria-describedby={
                    fieldState.invalid ? `${field.name}-error` : undefined
                  }
                  className={clsx(
                    "w-full min-w-0",
                    fieldState.invalid && "ring-2 ring-red-500",
                  )}
                  placeholder={t("quizz:titleQuizzPlaceholder")}
                />
                <FieldError
                  id={`${field.name}-error`}
                  errors={[fieldState.error]}
                />
              </div>
            )}
          />
        </div>

        <div className="studio-header-mode">
          <EditorEditingModeControl />
        </div>
        <StudioHeaderNavigation disabled={isSaving || !canSave} />
        <div className="studio-main-actions flex shrink-0 items-center gap-1.5">
          <span
            role="status"
            data-testid="editor-save-status"
            className="studio-save-announcement text-muted-foreground text-xs"
          >
            {ux(saveStatus)}
          </span>
          <Button
            type="button"
            className="ux-editor-secondary studio-header-add"
            disabled={isSaving || !canSave}
            aria-label={ux("Add screen")}
            title={ux("Add screen")}
            data-testid="editor-add-screen-btn"
            onClick={() => {
              setActiveTab("questions")
              addTimelineCard(addKind)
            }}
          >
            <Plus size={18} aria-hidden="true" />
          </Button>
          <Button
            type="button"
            className="ux-editor-secondary studio-header-preview"
            data-testid="editor-preview-btn"
            disabled={isSaving || !canSave}
            aria-label={ux("Preview")}
            title={ux("Preview")}
            onClick={() => setActiveTab("preview")}
          >
            <Play size={15} aria-hidden="true" />
            <span className="sr-only">{ux("Preview")}</span>
          </Button>
          <Button
            type="button"
            className="ux-editor-primary studio-header-save"
            onClick={handleSave}
            disabled={isSaving || !canSave}
            aria-busy={isSaving}
            data-testid="editor-save-btn"
          >
            <Save size={15} aria-hidden="true" />
            {t("common:save")}
          </Button>
        </div>
      </div>

      <ConflictDialog
        open={Boolean(conflict)}
        busy={isSaving}
        serverRevision={conflict?.serverRevision}
        expectedRevision={conflict?.expectedRevision}
        onReload={handleReloadConflict}
        onOverwrite={handleForceOverwriteConflict}
        onCancel={() => setConflict(null)}
      />

      <StudioConversionDialog />
      <StudioDraftDialog />
      {storageIssue && (
        <p
          role="status"
          className="px-4 py-2 text-sm text-[#536100] dark:text-[#e5ff37]"
          data-testid="studio-draft-warning"
        >
          {t("extensions:editor.draftStorageUnavailable")}
        </p>
      )}
      <AlertDialog
        open={navigationBlocked}
        onOpenChange={(open) => {
          if (!open) {
            cancelNavigation()
          }
        }}
        title={t("extensions:editor.unsavedExitTitle")}
        description={t("extensions:editor.unsavedExitDescription")}
        confirmLabel={t("extensions:editor.discardAndExit")}
        confirmTestId="editor-discard-exit"
        onConfirm={confirmNavigation}
      />
    </header>
  )
}

export default QuizzEditorHeader
