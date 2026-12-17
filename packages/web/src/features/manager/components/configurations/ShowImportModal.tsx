import Button from "@razzia/web/components/Button"
import { getTimelineKindOptions } from "@razzia/extensions/editor"
import { useEffect, useRef, type RefObject, type ReactNode } from "react"
import { describeShowImportIssue } from "./show-import-issue"
import "./show-import.css"
import { type ShowPreflightResult } from "@razzia/extensions/core"
import {
  AlertTriangle,
  FileSpreadsheet,
  FileText,
  Sparkles,
  XCircle,
} from "lucide-react"
import { AlertDialog as RadixAlertDialog } from "radix-ui"
import { useTranslation } from "react-i18next"

interface Props {
  open: boolean
  onOpenChange: (open: boolean) => void
  preflight: ShowPreflightResult | null
  isImporting: boolean
  onConfirm: () => void
  fileInputRef: RefObject<HTMLInputElement | null>
  review?: {
    title: string
    description: string
    confirmLabel: string
    disabled?: boolean
    children?: ReactNode
  }
}

type ImportFocusScope = Document | ShadowRoot

function deepActiveElement(scope: ImportFocusScope): Element | null {
  let active = scope.activeElement

  while (active?.shadowRoot?.activeElement) {
    active = active.shadowRoot.activeElement
  }

  return active
}

function inFocusScope(element: HTMLElement, scope: ImportFocusScope) {
  let root = element.getRootNode()

  while (root instanceof ShadowRoot && root !== scope) {
    root = root.host.getRootNode()
  }

  return root === scope
}

function isImportFocusTarget(
  element: Element | null,
  respectAriaHidden = false,
): element is HTMLElement {
  if (
    !(element instanceof HTMLElement) ||
    element === document.body ||
    element === document.documentElement ||
    !element.isConnected ||
    element.matches(":disabled") ||
    element.getClientRects().length === 0 ||
    getComputedStyle(element).visibility === "hidden" ||
    !(
      element.tabIndex >= 0 ||
      element.hasAttribute("tabindex") ||
      element.isContentEditable
    )
  ) {
    return false
  }

  // Hidden/inert state can live on the host outside the originating ShadowRoot.
  let current: Element | null = element

  while (current) {
    if (
      current.matches(
        '[data-testid="show-import-dialog"],[hidden],[inert],[role="dialog"][data-state="closed"],[role="alertdialog"][data-state="closed"]',
      ) ||
      (respectAriaHidden && current.getAttribute("aria-hidden") === "true")
    ) {
      return false
    }

    const root = current.getRootNode()
    current =
      current.parentElement ?? (root instanceof ShadowRoot ? root.host : null)
  }

  return true
}

export const ShowImportModal = ({
  open,
  onOpenChange,
  preflight,
  isImporting,
  onConfirm,
  fileInputRef,
  review,
}: Props) => {
  const { t, i18n } = useTranslation()
  const focusOrigin = useRef<HTMLElement | null>(null)
  const focusScope = useRef<ImportFocusScope | null>(null)
  const focusFrame = useRef(0)

  useEffect(() => () => cancelAnimationFrame(focusFrame.current), [])

  const rememberFocus = () => {
    cancelAnimationFrame(focusFrame.current)
    const root = fileInputRef.current?.getRootNode()
    const scope =
      root instanceof ShadowRoot || root instanceof Document ? root : null
    focusScope.current = scope
    const active = scope ? deepActiveElement(scope) : null
    // The dialog is portalled to document.body; its launcher can be in Shadow DOM.
    // Capture before Radix moves focus to Cancel.
    focusOrigin.current = isImportFocusTarget(active) ? active : null
  }
  const restoreFocus = (event: Event) => {
    event.preventDefault()
    cancelAnimationFrame(focusFrame.current)
    // Let Radix remove its focus scope and hideOthers state before restoring.
    focusFrame.current = requestAnimationFrame(() => {
      focusFrame.current = requestAnimationFrame(() => {
        const scope = focusScope.current

        if (!scope?.isConnected || !fileInputRef.current?.isConnected) {
          return
        }

        const canRestore = (element: HTMLElement | null) =>
          isImportFocusTarget(element, true) && inFocusScope(element, scope)
        let target = focusOrigin.current

        if (!canRestore(target)) {
          target = null

          for (const selector of [
            '[data-testid="choose-show-file"]',
            '[data-testid="import-show-button"]',
            '[data-testid="studio-question-import-button"]',
            '[data-testid="studio-question-library-button"]',
          ]) {
            target =
              Array.from(scope.querySelectorAll<HTMLElement>(selector)).find(
                canRestore,
              ) ?? null

            if (target) {
              break
            }
          }
        }

        target?.focus({ preventScroll: true })
        focusOrigin.current = null
      })
    })
  }

  if (!preflight) {
    return null
  }

  const { ok, format, summary, issues } = preflight
  const errors = issues.filter((i) => i.severity === "error")
  const warnings = issues.filter((i) => i.severity === "warning")
  const hasErrors = !ok || errors.length > 0
  const kindLabels = new Map(
    getTimelineKindOptions(t).map(({ value, label }) => [value, label]),
  )

  const getFormatLabel = () => {
    switch (format) {
      case "tada-xlsx":
        return t("extensions:showImport.formatTadaXlsx")

      case "tada-json":
        return t("extensions:showImport.formatTadaJson")

      case "enhanced-bundle":
        return t("extensions:showImport.formatEnhancedBundle")

      case "legacy-json":
        return t("extensions:showImport.formatLegacyJson")

      default:
        return ""
    }
  }

  return (
    <RadixAlertDialog.Root
      open={open}
      onOpenChange={(value) => {
        if (!isImporting) {
          onOpenChange(value)
        }
      }}
    >
      <RadixAlertDialog.Portal>
        <RadixAlertDialog.Overlay className="data-[state=open]:animate-fade fixed inset-0 z-50 bg-black/40" />

        <RadixAlertDialog.Content
          onOpenAutoFocus={rememberFocus}
          onCloseAutoFocus={restoreFocus}
          onClick={(e) => e.stopPropagation()}
          dir={i18n.dir()}
          className="show-import-review bg-background border-accent fixed top-1/2 left-1/2 z-50 flex max-h-[90dvh] w-[calc(100%-2rem)] max-w-2xl -translate-x-1/2 -translate-y-1/2 flex-col rounded-xl border-2 p-4 shadow-xl sm:p-6"
          data-testid="show-import-dialog"
        >
          {/* Header */}
          <div className="border-accent flex shrink-0 flex-wrap items-start justify-between gap-3 border-b pb-4">
            <div>
              <RadixAlertDialog.Title className="text-foreground flex items-center gap-2 text-xl font-bold">
                {(() => {
                  if (format === "tada-xlsx") {
                    return (
                      <FileSpreadsheet className="size-5 text-emerald-500" />
                    )
                  }

                  if (format === "enhanced-bundle") {
                    return <Sparkles className="size-5 text-amber-500" />
                  }

                  return <FileText className="text-primary size-5" />
                })()}
                {review?.title ?? t("extensions:showImport.dialogTitle")}
              </RadixAlertDialog.Title>

              <RadixAlertDialog.Description className="text-muted-foreground mt-1 text-sm">
                {review?.description ??
                  t("extensions:showImport.dialogDescription")}
              </RadixAlertDialog.Description>
            </div>

            <span className="bg-accent text-accent-foreground shrink-0 rounded-full px-3 py-1 text-xs font-semibold">
              {getFormatLabel()}
            </span>
          </div>

          {/* Scrollable Content Body */}
          <div className="min-h-0 flex-1 space-y-4 overflow-y-auto py-4">
            {summary && (
              <>
                {/* Show Title & Overview */}
                <div className="bg-accent/40 rounded-lg p-3">
                  <div className="text-muted-foreground text-xs font-semibold tracking-wider uppercase">
                    {t("extensions:showImport.showTitle")}
                  </div>
                  <div className="text-foreground mt-0.5 truncate text-base font-bold">
                    {summary.title || "—"}
                  </div>
                </div>

                {/* Stat Counters */}
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                  <div className="border-accent rounded-lg border p-2.5 text-center">
                    <div className="text-muted-foreground text-xs">
                      {t("extensions:showImport.totalCards")}
                    </div>
                    <div className="text-foreground text-lg font-bold">
                      {summary.totalCards}
                    </div>
                  </div>

                  <div className="border-accent rounded-lg border p-2.5 text-center">
                    <div className="text-muted-foreground text-xs">
                      {t("extensions:showImport.questions")}
                    </div>
                    <div className="text-foreground text-lg font-bold">
                      {summary.questionCount}
                      <span className="text-muted-foreground ml-1 text-xs font-normal">
                        ({summary.quizCount}Q / {summary.surveyCount}S)
                      </span>
                    </div>
                  </div>

                  <div className="border-accent rounded-lg border p-2.5 text-center">
                    <div className="text-muted-foreground text-xs">
                      {t("extensions:showImport.scenes")}
                    </div>
                    <div className="text-foreground text-lg font-bold">
                      {summary.sceneCount}
                    </div>
                  </div>

                  <div className="border-accent rounded-lg border p-2.5 text-center">
                    <div className="text-muted-foreground text-xs">
                      {t("extensions:showImport.mediaAssets")}
                    </div>
                    <div className="text-foreground text-lg font-bold">
                      {summary.mediaCount}
                      {summary.answerImageCount > 0 && (
                        <span className="text-muted-foreground ml-1 text-xs font-normal">
                          (+{summary.answerImageCount} img)
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                {/* Ordered Timeline Preview */}
                <div>
                  <h4 className="text-foreground mb-2 text-sm font-semibold">
                    {t("extensions:showImport.timelineHeading")}
                  </h4>
                  <div
                    className="border-accent max-h-48 overflow-auto rounded-lg border"
                    tabIndex={0}
                    role="region"
                    aria-label={t("extensions:showImport.timelineHeading")}
                  >
                    <table className="w-full min-w-[500px] text-start text-xs">
                      <thead className="bg-accent/60 text-muted-foreground sticky top-0 font-semibold">
                        <tr>
                          <th className="w-8 p-2 text-center">#</th>
                          <th className="w-24 p-2">
                            {t("extensions:showImport.colKind")}
                          </th>
                          <th className="w-20 p-2">
                            {t("extensions:showImport.colKey")}
                          </th>
                          <th className="p-2">
                            {t("extensions:showImport.colTitle")}
                          </th>
                          <th className="w-16 p-2 text-center">
                            {t("extensions:showImport.colAdvance")}
                          </th>
                          <th className="w-16 p-2 text-center">
                            {t("extensions:showImport.colMedia")}
                          </th>
                        </tr>
                      </thead>
                      <tbody className="divide-accent divide-y">
                        {summary.timelinePreview.map((item) => (
                          <tr
                            key={`${item.order}-${item.key}`}
                            className="hover:bg-accent/20"
                          >
                            <td className="text-muted-foreground p-2 text-center">
                              {item.order}
                            </td>
                            <td className="p-2">
                              <span className="bg-accent text-accent-foreground rounded px-1.5 py-0.5 font-medium">
                                {kindLabels.get(item.kind) ?? item.kind}
                              </span>
                            </td>
                            <td className="text-muted-foreground max-w-[80px] truncate p-2 font-mono">
                              {item.key}
                            </td>
                            <td className="max-w-[220px] truncate p-2">
                              {item.title ?? item.questionText ?? "—"}
                            </td>
                            <td className="text-muted-foreground p-2 text-center">
                              {item.advance === "manual"
                                ? t("extensions:showImport.advanceManual")
                                : t("extensions:showImport.advanceAuto")}
                            </td>
                            <td className="p-2 text-center">
                              {item.hasMedia ||
                              (item.answerImageCount &&
                                item.answerImageCount > 0) ? (
                                <span className="font-bold text-emerald-500">
                                  ✓
                                </span>
                              ) : (
                                <span className="text-muted-foreground">—</span>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </>
            )}

            {review?.children}

            {/* Error Messages */}
            {errors.length > 0 && (
              <div
                className="space-y-1.5 rounded-lg border border-red-500/30 bg-red-500/10 p-3 text-xs text-red-600 dark:text-red-400"
                data-testid="show-import-errors"
              >
                <div className="flex items-center gap-1.5 font-bold">
                  <XCircle className="size-4 shrink-0 stroke-red-500" />
                  {t("extensions:showImport.errorsHeading")}
                </div>
                <ul className="list-disc space-y-1 ps-5">
                  {errors.map((err, idx) => {
                    const issue = describeShowImportIssue(err, t)

                    return (
                      <li key={idx}>
                        {issue.location ? (
                          <strong className="show-import-error-location font-mono">
                            [{issue.location}]{" "}
                          </strong>
                        ) : null}
                        {issue.message}
                      </li>
                    )
                  })}
                </ul>
              </div>
            )}

            {/* Warnings */}
            {warnings.length > 0 && (
              <div
                className="space-y-1.5 rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-700 dark:text-amber-400"
                data-testid="show-import-warnings"
              >
                <div className="flex items-center gap-1.5 font-bold">
                  <AlertTriangle className="size-4 shrink-0 stroke-amber-500" />
                  {t("extensions:showImport.warningsHeading")}
                </div>
                <ul className="list-disc space-y-1 ps-5">
                  {warnings.map((warn, idx) => (
                    <li key={idx}>
                      {warn.cardKey ? (
                        <strong className="font-mono">
                          [{warn.cardKey}]:{" "}
                        </strong>
                      ) : null}
                      {t(warn.messageKey) || warn.messageKey}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>

          {/* Footer Actions */}
          <div className="border-accent flex shrink-0 justify-end gap-2 border-t pt-4">
            <RadixAlertDialog.Cancel asChild>
              <Button
                className="bg-accent text-accent-foreground px-4 py-2 text-sm font-semibold"
                onClick={() => onOpenChange(false)}
                data-testid="show-import-cancel"
                disabled={isImporting}
              >
                {t("extensions:showImport.cancelButton")}
              </Button>
            </RadixAlertDialog.Cancel>

            <Button
              className="bg-primary text-primary-foreground px-4 py-2 text-sm font-semibold disabled:opacity-50"
              onClick={onConfirm}
              disabled={hasErrors || isImporting || review?.disabled}
              data-testid="show-import-commit"
            >
              {isImporting
                ? t("extensions:showImport.importing")
                : (review?.confirmLabel ??
                  t("extensions:showImport.commitButton"))}
            </Button>
          </div>
        </RadixAlertDialog.Content>
      </RadixAlertDialog.Portal>
    </RadixAlertDialog.Root>
  )
}
