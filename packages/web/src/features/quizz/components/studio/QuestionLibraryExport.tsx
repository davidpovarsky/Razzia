import { useId, useMemo, useState } from "react"
import { useTranslation } from "react-i18next"
import { Download } from "lucide-react"
import {
  exportSimpleShowQuestions,
  MAX_SIMPLE_SHOW_QUESTIONS,
} from "@razzia/extensions/core"
import Button from "@razzia/web/components/Button"
import { downloadBuffer } from "@razzia/web/features/manager/components/configurations/use-show-file-actions"
import {
  planQuestionLibraryExport,
  type QuestionLibraryEntry,
  type QuestionLibraryExportScope,
} from "./studio-question-library-export"

export function QuestionLibraryExport({
  entries,
  selectedIds,
  gameId,
  loading,
}: {
  entries: readonly QuestionLibraryEntry[]
  selectedIds: readonly string[]
  gameId: string
  loading: boolean
}) {
  const { t, i18n } = useTranslation()
  const label = (key: string, options?: Record<string, unknown>) =>
    t(`extensions:studio.questionImport.export.${key}`, options ?? {})
  const panelId = useId()
  const [expanded, setExpanded] = useState(false)
  const [scope, setScope] = useState<QuestionLibraryExportScope>("selected")
  const [error, setError] = useState(false)
  const activeScope = scope === "game" && !gameId ? "selected" : scope
  const plan = useMemo(
    () =>
      planQuestionLibraryExport({
        entries,
        selectedIds,
        gameId,
        scope: activeScope,
      }),
    [entries, selectedIds, gameId, activeScope],
  )
  const tooMany = plan.ready.length > MAX_SIMPLE_SHOW_QUESTIONS

  const download = () => {
    if (loading || !plan.ready.length || tooMany) {
      return
    }

    try {
      const bytes = exportSimpleShowQuestions(
        plan.ready.map((entry) => entry.card),
        {
          locale: i18n.resolvedLanguage?.startsWith("he") ? "he" : "en",
          sources: plan.ready.map(
            (entry) => `${entry.gameTitle} · ${entry.id}`,
          ),
        },
      )
      downloadBuffer(
        bytes,
        plan.filename,
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      )
      setError(false)
    } catch {
      setError(true)
    }
  }

  return (
    <div className="flex min-w-0 flex-col gap-2">
      <Button
        type="button"
        size="sm"
        className="border-accent bg-background text-foreground self-start border"
        data-testid="studio-question-export-toggle"
        aria-expanded={expanded}
        aria-controls={panelId}
        disabled={loading || !entries.length}
        onClick={() => {
          setExpanded(!expanded)
          setError(false)
        }}
      >
        <Download size={16} aria-hidden="true" />
        {label("button")}
      </Button>
      {expanded && (
        <section
          id={panelId}
          data-testid="studio-question-export-review"
          className="border-accent flex min-w-0 flex-col gap-2 rounded-md border p-3 text-sm"
        >
          <label className="flex flex-col gap-1">
            <span>{label("scope")}</span>
            <select
              data-testid="studio-question-export-scope"
              className="border-accent bg-background rounded-md border p-2"
              value={activeScope}
              onChange={(event) => {
                setScope(event.target.value as QuestionLibraryExportScope)
                setError(false)
              }}
            >
              <option value="selected">{label("selected")}</option>
              <option value="game" disabled={!gameId}>
                {label("game")}
              </option>
              <option value="all">
                {t("extensions:studio.questionImport.allGames")}
              </option>
            </select>
          </label>
          <p className="text-muted-foreground text-xs">
            {label("description")}
          </p>
          <p
            role="status"
            data-testid="studio-question-export-counts"
            data-ready-count={plan.ready.length}
            data-total-count={plan.total}
          >
            {label("summary", { ready: plan.ready.length, total: plan.total })}
          </p>
          {plan.excluded.length > 0 && (
            <details>
              <summary className="cursor-pointer">
                {label("excluded", { count: plan.excluded.length })}
              </summary>
              <ul className="mt-2 max-h-36 space-y-2 overflow-y-auto text-xs">
                {plan.excluded.map(({ entry, reason }) => (
                  <li key={entry.id}>
                    <p>
                      {entry.gameTitle} · {entry.question}
                    </p>
                    <p className="text-muted-foreground">
                      {reason === "linked" || reason === "personalise"
                        ? t(`extensions:studio.questionImport.${reason}`)
                        : label(reason)}
                    </p>
                  </li>
                ))}
              </ul>
            </details>
          )}
          {tooMany && (
            <p role="alert">
              {label("limit", { count: MAX_SIMPLE_SHOW_QUESTIONS })}
            </p>
          )}
          {error && <p role="alert">{label("error")}</p>}
          <div className="flex flex-wrap justify-end gap-2">
            <Button type="button" size="sm" onClick={() => setExpanded(false)}>
              {t("common:cancel")}
            </Button>
            <Button
              type="button"
              size="sm"
              data-testid="studio-question-export-download"
              disabled={loading || !plan.ready.length || tooMany}
              onClick={download}
            >
              {label("download", { count: plan.ready.length })}
            </Button>
          </div>
        </section>
      )}
    </div>
  )
}
