import { StudioConversionDialog } from "./studio/header-controls"
import { useState } from "react"
import { useCompositeQuizzSave } from "./studio/use-composite-quizz-save"
import { StudioDraftDialog } from "./studio/studio-draft-dialog"
import { StudioHistoryControls } from "./studio/studio-history-controls"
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
    savedQuizId,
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
  const { storageIssue, activeTab, setActiveTab } = useStudioEditor()
  const [advancedMenu, setAdvancedMenu] = useState(false)
  const needsSave =
    hasUnsavedChanges || isNew || saveFailed || Boolean(conflict)
  const { t } = useTranslation()

  const ux = (key: string) =>
    t(key, { ns: "tadazzSite", keySeparator: false, nsSeparator: false })

  return (
    <header
      aria-busy={isSaving}
      className="ux-editor-header bg-background border-border z-20 flex w-full max-w-full flex-col overflow-x-hidden border-b shadow-sm"
    >
      {/* Row 1 / Top: Quiz Title + Studio Navigation Tabs + Exit / Save */}
      <div className="editor-primary-row flex min-h-14 w-full flex-wrap items-center justify-between gap-2 px-3 py-1.5 sm:gap-4 sm:px-4">
        <Button
          type="button"
          className="ux-editor-secondary px-3 py-2 text-sm"
          onClick={handleExit}
          data-testid="editor-exit-btn"
        >
          {ux("Back to my games")}
        </Button>
        {/* Title input */}
        <div className="flex min-w-0 shrink-0 items-center gap-2 sm:gap-4">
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
                    "w-32 shrink-0 sm:w-48 md:w-56",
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

        <div className="flex flex-wrap items-center gap-1.5">
          {activeTab !== "questions" && (
            <Button
              type="button"
              className="ux-editor-secondary"
              onClick={() => setActiveTab("questions")}
            >
              {ux("Back to editing")}
            </Button>
          )}
          <Button
            type="button"
            className="ux-editor-secondary"
            onClick={() =>
              setActiveTab(activeTab === "design" ? "questions" : "design")
            }
          >
            {ux("Design")}
          </Button>
          <Button
            type="button"
            className="ux-editor-secondary"
            aria-expanded={advancedMenu}
            onClick={() => setAdvancedMenu(!advancedMenu)}
          >
            {ux("Advanced options")}
          </Button>
        </div>

        {/* Right: Exit and Save Buttons */}
        <div className="flex w-full min-w-0 flex-wrap items-center gap-1.5 sm:ms-auto sm:w-auto sm:gap-2">
          <StudioHistoryControls disabled={isSaving || !canSave} />
          <span
            role="status"
            data-testid="editor-save-status"
            className="text-muted-foreground text-xs"
          >
            {ux(
              isSaving
                ? "Saving…"
                : saveFailed || conflict
                  ? "Save failed. Try again."
                  : hasUnsavedChanges || isNew
                    ? "Unsaved changes"
                    : "Saved",
            )}
          </span>
          <Button
            type="button"
            className="ux-editor-secondary"
            disabled={isSaving || !canSave}
            onClick={() => setActiveTab("preview")}
          >
            {ux("Preview")}
          </Button>
          <Button
            type="button"
            className={needsSave ? "ux-editor-secondary" : "ux-editor-primary"}
            disabled={isSaving || !canSave || hasUnsavedChanges || !savedQuizId}
            onClick={() =>
              savedQuizId &&
              window.location.assign(
                `/studio/prepare?quiz=${encodeURIComponent(savedQuizId)}`,
              )
            }
          >
            {ux("Host")}
          </Button>
          <Button
            type="button"
            className={needsSave ? "ux-editor-primary" : "ux-editor-secondary"}
            onClick={handleSave}
            disabled={isSaving || !canSave}
            aria-busy={isSaving}
            data-testid="editor-save-btn"
          >
            {t("common:save")}
          </Button>
        </div>
      </div>

      {advancedMenu && (
        <div className="ux-editor-advanced-menu">
          {(["settings", "participants", "launch"] as const).map((tab) => (
            <Button
              key={tab}
              type="button"
              className="ux-editor-secondary"
              onClick={() => {
                setActiveTab(tab)
                setAdvancedMenu(false)
              }}
            >
              {t(`extensions:studio.tabs.${tab}`)}
            </Button>
          ))}
        </div>
      )}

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
