import { useLayoutEffect, useMemo, useRef, useState } from "react"
import { useTranslation } from "react-i18next"
import { BookOpen, FileSpreadsheet } from "lucide-react"
import { Dialog } from "@razzia/extensions/platform-ui"
import {
  isQuizExtrasV2,
  preflightShowImport,
  type ShowPreflightResult,
} from "@razzia/extensions/core"
import Button from "@razzia/web/components/Button"
import Input from "@razzia/web/components/Input"
import { requestAuthHeaders } from "@razzia/web/lib/request-auth"
import { ShowImportModal } from "@razzia/web/features/manager/components/configurations/ShowImportModal"
import { useQuizzEditor } from "@razzia/web/features/quizz/contexts/quizz-editor-context"
import { useStudioEditor } from "./studio-editor-context"
import { studioContent } from "./studio-snapshot"
import { StudioQuestionShuffleControls } from "./studio-question-shuffle-controls"
import {
  canReplaceImportedQuestions,
  countImportedDuplicates,
  hasEmptyQuestionScaffold,
  isQuestionWorkbookFile,
  mergeImportedQuestions,
  questionsFromPreflight,
  type QuestionInsertion,
} from "./studio-question-import"

import { QuestionLibraryExport } from "./QuestionLibraryExport"
import type { QuestionLibraryEntry as LibraryEntry } from "./studio-question-library-export"

export function StudioQuestionImportControls() {
  const { t, i18n } = useTranslation()
  const label = (key: string, options?: Record<string, unknown>) =>
    t(`extensions:studio.questionImport.${key}`, options ?? {})
  const { extrasStatus, quizzId, questions } = useQuizzEditor()
  const { captureStudioSnapshot, editStudioContent } = useStudioEditor()
  const libraryTrigger = useRef<HTMLButtonElement | null>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const inFlight = useRef(false)
  const owner = useRef(quizzId)
  useLayoutEffect(() => {
    owner.current = quizzId
  }, [quizzId])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const [preflight, setPreflight] = useState<ShowPreflightResult | null>(null)
  const [baseline, setBaseline] = useState("")
  const [sourceName, setSourceName] = useState("")
  const [insertion, setInsertion] = useState<QuestionInsertion>("append")
  const [confirmed, setConfirmed] = useState(false)
  const [openLibrary, setOpenLibrary] = useState(false)
  const [loadingLibrary, setLoadingLibrary] = useState(false)
  const [library, setLibrary] = useState<LibraryEntry[]>([])
  const [query, setQuery] = useState("")
  const [game, setGame] = useState("")
  const [selected, setSelected] = useState<string[]>([])
  const [visible, setVisible] = useState(50)
  const snapshot = preflight ? captureStudioSnapshot() : null
  const prepared = useMemo(
    () => preflight && questionsFromPreflight(preflight),
    [preflight],
  )
  const existingCount =
    snapshot && hasEmptyQuestionScaffold(snapshot) ? 0 : questions.length
  const importedCount = prepared?.length ?? 0
  const canReplace = Boolean(
    snapshot &&
    isQuizExtrasV2(snapshot.extras) &&
    canReplaceImportedQuestions(snapshot.extras),
  )
  const selectedIndex =
    snapshot && isQuizExtrasV2(snapshot.extras)
      ? snapshot.extras.timeline.findIndex(
          (item) => item.id === snapshot.selectedTimelineId,
        )
      : -1
  const canInsert = Boolean(
    snapshot &&
    isQuizExtrasV2(snapshot.extras) &&
    existingCount > 0 &&
    selectedIndex >= 0 &&
    snapshot.extras.timeline[selectedIndex]?.kind === "question" &&
    snapshot.extras.timeline[selectedIndex + 1]?.kind !== "media",
  )
  const ready = extrasStatus === "ready"
  const duplicateCount = prepared
    ? countImportedDuplicates(questions, prepared)
    : 0
  const filtered = library.filter(
    (entry) =>
      (!game || entry.gameId === game) &&
      (!query.trim() ||
        `${entry.question} ${entry.gameTitle}`
          .toLocaleLowerCase()
          .includes(query.trim().toLocaleLowerCase())),
  )
  const games = [
    ...new Map(library.map((entry) => [entry.gameId, entry.gameTitle])),
  ]
  const selectedCards = selected.flatMap((id) => {
    const card = library.find((entry) => entry.id === id)?.card

    return card ? [{ ...card, key: id }] : []
  })

  const beginReview = (result: ShowPreflightResult, name: string) => {
    const current = captureStudioSnapshot()

    if (!current) {
      setError(label("notReady"))

      return
    }

    setBaseline(studioContent(current))
    setInsertion("append")
    setConfirmed(false)
    setSourceName(name)
    setPreflight(
      result.ok && !questionsFromPreflight(result)
        ? {
            ...result,
            ok: false,
            issues: [
              ...result.issues,
              {
                severity: "error",
                code: "QUESTION_ONLY",
                messageKey: "extensions:studio.questionImport.questionOnly",
              },
            ],
          }
        : result,
    )
  }

  const readFile = async (file: File) => {
    if (inFlight.current) {
      return
    }

    const currentOwner = owner.current
    inFlight.current = true
    setBusy(true)
    setError("")

    try {
      if (!isQuestionWorkbookFile(file.name, file.size)) {
        setError(label("fileRule"))

        return
      }

      const bytes = new Uint8Array(await file.arrayBuffer())

      if (owner.current !== currentOwner) {
        return
      }

      beginReview(preflightShowImport(bytes, file.name), file.name)
    } catch {
      setError(label("readError"))
    } finally {
      inFlight.current = false
      setBusy(false)
    }
  }

  const browse = async () => {
    if (inFlight.current) {
      return
    }

    const currentOwner = owner.current
    setError("")
    setOpenLibrary(true)
    setLoadingLibrary(true)
    setLibrary([])
    setSelected([])
    setQuery("")
    setGame("")
    setVisible(50)
    inFlight.current = true

    try {
      const response = await fetch("/api/extensions/catalogue/questions", {
        headers: await requestAuthHeaders(),
        cache: "no-store",
      })

      if (!response.ok) {
        throw new Error("Question library unavailable")
      }

      const result = (await response.json()) as { questions?: LibraryEntry[] }

      if (!Array.isArray(result.questions)) {
        throw new Error("Invalid question library")
      }

      if (owner.current !== currentOwner) {
        return
      }

      setLibrary(result.questions)
    } catch {
      setError(label("libraryError"))
    } finally {
      inFlight.current = false
      setLoadingLibrary(false)
    }
  }

  const reviewSelection = () => {
    if (!selectedCards.length) {
      return
    }

    const result = preflightShowImport(
      JSON.stringify({
        format: "tada-show",
        version: 1,
        title: label("library"),
        baseGameMode: "quiz",
        settings: [],
        cards: selectedCards,
      }),
      "questions.json",
    )
    setOpenLibrary(false)
    beginReview(result, label("library"))
  }

  const commit = () => {
    if (
      inFlight.current ||
      !prepared?.length ||
      !snapshot ||
      (insertion === "replace" && (!confirmed || !canReplace)) ||
      (insertion === "after-selected" && !canInsert)
    ) {
      return
    }

    const current = captureStudioSnapshot()

    if (!current || studioContent(current) !== baseline) {
      setError(label("changed"))
      setPreflight(null)

      return
    }

    inFlight.current = true

    try {
      const result = { applied: false }
      editStudioContent((draft) => {
        if (studioContent(draft) !== baseline) {
          return
        }

        const next = mergeImportedQuestions(draft, prepared, { insertion })

        if (!next) {
          return
        }

        Object.assign(draft, next)
        result.applied = true
      })

      if (!result.applied) {
        throw new Error("Invalid import")
      }

      setPreflight(null)
      setSelected([])
      setError("")
    } catch {
      setError(label("mergeError"))
      setPreflight(null)
    } finally {
      inFlight.current = false
    }
  }

  return (
    <>
      <div
        className="studio-next-question-import-row studio-question-actions"
        dir={i18n.dir()}
      >
        <Button
          type="button"
          className="studio-next-question-import-action"
          disabled={!ready || busy}
          onClick={(event) => {
            libraryTrigger.current = event.currentTarget
            void browse()
          }}
          data-testid="studio-question-library-button"
        >
          <BookOpen size={15} aria-hidden="true" />
          <span>{label("library")}</span>
        </Button>
        <Button
          type="button"
          className="studio-next-question-import-action"
          disabled={!ready || busy}
          onClick={() => fileInputRef.current?.click()}
          data-testid="studio-question-import-button"
        >
          <FileSpreadsheet size={15} aria-hidden="true" />
          <span>{label("excel")}</span>
        </Button>
        <StudioQuestionShuffleControls
          compact
          disabled={busy || Boolean(preflight) || openLibrary}
        />
        <input
          type="file"
          accept=".xlsx"
          className="hidden"
          ref={fileInputRef}
          data-testid="studio-question-import-input"
          onChange={(event) => {
            const file = event.target.files?.[0]
            event.target.value = ""

            if (file) {
              void readFile(file)
            }
          }}
        />
      </div>
      {error && !openLibrary && (
        <p role="alert" className="text-xs text-red-600">
          {error}
        </p>
      )}
      {openLibrary && (
        <Dialog
          title={label("library")}
          description={label("libraryDescription")}
          open={openLibrary}
          onOpenChange={setOpenLibrary}
          onClose={() => {
            // Wait for the modal to release focus before returning to the invoking button.
            requestAnimationFrame(() => {
              const trigger = libraryTrigger.current

              if (trigger?.isConnected && !trigger.disabled) {
                trigger.focus({ preventScroll: true })
              }
            })
          }}
          closeLabel={t("common:close")}
          className="studio-question-library-dialog"
          data-testid="studio-question-library"
        >
          <div dir={i18n.dir()} className="flex min-w-0 flex-col gap-3">
            <Input
              value={query}
              aria-label={label("search")}
              placeholder={label("search")}
              onChange={(event) => {
                setQuery(event.target.value)
                setVisible(50)
              }}
            />
            <select
              className="border-accent bg-background rounded-md border p-2"
              aria-label={label("allGames")}
              value={game}
              onChange={(event) => {
                setGame(event.target.value)
                setVisible(50)
              }}
            >
              <option value="">{label("allGames")}</option>
              {games.map(([id, title]) => (
                <option key={id} value={id}>
                  {title}
                </option>
              ))}
            </select>
            {loadingLibrary && <p role="status">{label("loading")}</p>}
            {error && (
              <p role="alert" className="text-red-600">
                {error}
              </p>
            )}
            {!loadingLibrary && !error && (
              <>
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <Button
                    type="button"
                    size="sm"
                    className="text-primary bg-transparent p-0 text-xs font-normal underline"
                    onClick={() =>
                      setSelected([
                        ...new Set([
                          ...selected,
                          ...filtered
                            .slice(0, visible)
                            .filter((entry) => entry.card)
                            .map((entry) => entry.id),
                        ]),
                      ])
                    }
                  >
                    {label("selectShown")}
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    className="text-primary bg-transparent p-0 text-xs font-normal underline"
                    onClick={() => setSelected([])}
                  >
                    {label("clear")}
                  </Button>
                </div>
                <div className="studio-question-library-list border-accent max-h-[42dvh] overflow-y-auto rounded-md border">
                  {filtered.slice(0, visible).map((entry) => (
                    <div
                      key={entry.id}
                      data-question-library-id={entry.id}
                      className="border-accent flex items-start gap-2 border-b p-3 text-sm"
                    >
                      <input
                        type="checkbox"
                        className="accent-primary mt-1"
                        checked={selected.includes(entry.id)}
                        disabled={!entry.card}
                        aria-label={entry.question}
                        onChange={(event) =>
                          setSelected(
                            event.target.checked
                              ? [...selected, entry.id]
                              : selected.filter((id) => id !== entry.id),
                          )
                        }
                      />
                      <div className="min-w-0 flex-1">
                        <span className="text-muted-foreground block text-xs">
                          {entry.gameTitle} ·{" "}
                          {entry.kind === "quiz"
                            ? label("quiz")
                            : label("survey")}
                        </span>
                        <p>{entry.question}</p>
                        {entry.reason && (
                          <p className="text-muted-foreground text-xs">
                            {label(entry.reason)}
                          </p>
                        )}
                        {entry.card && (
                          <details className="mt-1 text-xs">
                            <summary className="cursor-pointer">
                              {label("answers")}
                            </summary>
                            <ol className="list-decimal ps-5">
                              {entry.card.answers.map((answer, index) => (
                                <li key={index}>
                                  {answer.text}
                                  {answer.imageUrl && ` · ${label("image")}`}
                                  {entry.card?.kind === "quiz" &&
                                    entry.card.questionType !== "estimation" &&
                                    entry.card.correctAnswers.includes(
                                      index + 1,
                                    ) &&
                                    " ✓"}
                                </li>
                              ))}
                            </ol>
                          </details>
                        )}
                      </div>
                    </div>
                  ))}
                  {!filtered.length && (
                    <p className="p-3 text-sm">{label("empty")}</p>
                  )}
                  {filtered.length > visible && (
                    <Button
                      type="button"
                      className="m-2"
                      onClick={() => setVisible(visible + 50)}
                    >
                      {label("more")}
                    </Button>
                  )}
                </div>
              </>
            )}
            <QuestionLibraryExport
              entries={library}
              selectedIds={selected}
              gameId={game}
              loading={loadingLibrary}
            />
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span role="status" className="text-muted-foreground text-xs">
                {label("selected", { count: selectedCards.length })}
              </span>
              <Button
                type="button"
                className="bg-primary text-primary-foreground"
                disabled={!selectedCards.length || loadingLibrary}
                onClick={reviewSelection}
              >
                {label("review", { count: selectedCards.length })}
              </Button>
            </div>
          </div>
        </Dialog>
      )}
      <ShowImportModal
        open={Boolean(preflight)}
        preflight={preflight}
        onOpenChange={(open) => {
          if (!open) {
            setPreflight(null)
          }
        }}
        isImporting={false}
        onConfirm={commit}
        fileInputRef={fileInputRef}
        review={{
          title: label("reviewTitle"),
          description: sourceName,
          confirmLabel: label(
            insertion === "replace" ? "replaceCount" : "addCount",
            { count: importedCount },
          ),
          disabled:
            !prepared?.length ||
            (insertion === "replace" && (!confirmed || !canReplace)) ||
            (insertion === "after-selected" && !canInsert),
          children: prepared?.length ? (
            <fieldset className="border-accent flex flex-col gap-2 rounded-lg border p-3 text-sm">
              <legend className="px-1 font-medium">
                {label("destination")}
              </legend>
              {(["append", "after-selected", "replace"] as const).map(
                (mode) => (
                  <label key={mode} className="flex items-center gap-2">
                    <input
                      type="radio"
                      name="question-import-position"
                      value={mode}
                      checked={insertion === mode}
                      disabled={
                        (mode === "replace" && !canReplace) ||
                        (mode === "after-selected" && !canInsert)
                      }
                      onChange={() => {
                        setInsertion(mode)
                        setConfirmed(false)
                      }}
                    />
                    {label(mode)}
                  </label>
                ),
              )}
              {!canReplace && (
                <p className="text-muted-foreground text-xs">
                  {label("replaceUnavailable")}
                </p>
              )}
              {insertion === "replace" && (
                <label className="flex items-center gap-2 text-red-600">
                  <input
                    type="checkbox"
                    checked={confirmed}
                    onChange={(event) => setConfirmed(event.target.checked)}
                  />
                  {label("confirmReplace", { count: existingCount })}
                </label>
              )}
              <p role="status">
                {label("counts", {
                  before: existingCount,
                  after:
                    insertion === "replace"
                      ? importedCount
                      : existingCount + importedCount,
                })}
              </p>
              {duplicateCount > 0 && (
                <p className="text-amber-700">
                  {label("duplicates", { count: duplicateCount })}
                </p>
              )}
              <p className="text-muted-foreground text-xs">
                {label("preserve")}
              </p>
            </fieldset>
          ) : undefined,
        }}
      />
    </>
  )
}
