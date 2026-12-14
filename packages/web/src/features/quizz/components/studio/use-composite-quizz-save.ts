import type { StudioSnapshot } from "./studio-snapshot"
import { useStudioEditor } from "./studio-editor-context"
import type { QuizzValidated } from "@razzia/common/validators/quizz"
import {
  computeCanonicalBaseDigest,
  createDefaultQuizExtrasV2,
  generateQuestionId,
  isQuizExtrasV2,
} from "@razzia/extensions/core"
import {
  CompositeApiClient,
  RevisionConflictError,
  type SaveCompositeResult,
} from "@razzia/extensions/editor"
import {
  createQuizz,
  quizzKeys,
  updateQuizz,
} from "@razzia/web/features/manager/queries"
import {
  useQuizzEditor,
  type QuizzFormValues,
} from "@razzia/web/features/quizz/contexts/quizz-editor-context"
import { ApiError, api, unwrap } from "@razzia/web/lib/api"
import { useMutation, useQueryClient } from "@tanstack/react-query"
import { useBlocker, useNavigate } from "@tanstack/react-router"
import {
  useEffect,
  useEffectEvent,
  useRef,
  useState,
  type BaseSyntheticEvent,
} from "react"
import { useFormContext, useWatch } from "react-hook-form"
import toast from "react-hot-toast"
import { useTranslation } from "react-i18next"

// Compare the own data returned by the configured URL/JSON search parser.
function hasSameParsedSearch(current: unknown, next: unknown): boolean {
  if (current === next) {
    return true
  }

  if (
    current === null ||
    next === null ||
    typeof current !== "object" ||
    typeof next !== "object" ||
    Array.isArray(current) !== Array.isArray(next)
  ) {
    return false
  }

  if (
    Array.isArray(current) &&
    Array.isArray(next) &&
    current.length !== next.length
  ) {
    return false
  }

  const currentEntries = new Map<string, unknown>(Object.entries(current))
  const nextEntries = new Map<string, unknown>(Object.entries(next))

  if (currentEntries.size !== nextEntries.size) {
    return false
  }

  for (const [key, value] of currentEntries) {
    if (
      !nextEntries.has(key) ||
      !hasSameParsedSearch(value, nextEntries.get(key))
    ) {
      return false
    }
  }

  return true
}

/** Composite persistence and conflict handling belong to the downstream editor. */
export function useCompositeQuizzSave() {
  const {
    quizzId,
    questionIds,
    setCurrentIndex,
    setQuestionIds,
    extras,
    setExtras,
    acceptExtrasBaseline,
    isExtrasDirty,
    extrasStatus,
    conflict,
    setConflict,
  } = useQuizzEditor()
  const {
    handleSubmit,
    control,
    reset,
    formState: { isSubmitting, isDirty },
  } = useFormContext<QuizzFormValues, unknown, QuizzValidated>()
  const {
    timeline,
    selectTimelineItem,
    setActiveTab,
    pendingDraft,
    draftConflict,
    captureStudioSnapshot,
    acceptSavedDraft,
    acceptReloadedDraft,
    discardCurrentDraft,
    clearStudioHistory,
  } = useStudioEditor()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const { t } = useTranslation()
  const [saveFailed, setSaveFailed] = useState(false)
  const autoSaving = useRef(false)
  const activeSavePromise = useRef<Promise<void> | null>(null)
  const latestRevisionRef = useRef<number | undefined>(extras?.revision)
  const lastAutoAttempt = useRef("")

  useEffect(() => {
    latestRevisionRef.current = extras?.revision
  }, [extras?.revision])
  const watchedValues = useWatch({ control })
  const allowNavigation = useRef(false)
  const hasUnsavedChanges = isDirty || isExtrasDirty
  const targetQuizId =
    quizzId ??
    (extras && !["temp-quiz", "temp-new"].includes(extras.quizId)
      ? extras.quizId
      : null)
  const navigationBlocker = useBlocker({
    // In-place navigation keeps this editor and its unsaved input mounted.
    shouldBlockFn: ({ current, next }) =>
      hasUnsavedChanges &&
      !allowNavigation.current &&
      (current.routeId !== next.routeId ||
        current.pathname !== next.pathname ||
        !hasSameParsedSearch(current.search, next.search)),
    enableBeforeUnload: () => hasUnsavedChanges && !allowNavigation.current,
    withResolver: true,
  })

  const handleExit = () => {
    navigate({ to: "/manager/config" })
  }

  const onError = (error: Error) => {
    setSaveFailed(true)
    toast.error(
      t(error instanceof ApiError ? error.key : "errors:quizz.failedToSave"),
    )
  }

  const onSaved = (
    messageKey: string,
    submitted: StudioSnapshot | null,
    receipt?: SaveCompositeResult,
  ) => {
    setSaveFailed(false)
    window.dispatchEvent(new Event("tadazz:editor-progress"))

    if (submitted) {
      const saved = receipt
        ? {
            ...submitted,
            extras: {
              ...submitted.extras,
              quizId: receipt.quizId,
              revision: receipt.revision,
              baseDigest: receipt.baseDigest,
            },
          }
        : submitted
      acceptExtrasBaseline(saved.extras)

      if (!acceptSavedDraft(saved)) {
        reset(saved.values, { keepValues: true, keepDirty: true })
        queryClient.invalidateQueries({ queryKey: quizzKeys.all })
        toast.success(t("extensions:editor.savedWithNewerEdits"))

        return
      }

      reset(saved.values)
      acceptReloadedDraft(saved)
    }

    queryClient.invalidateQueries({ queryKey: quizzKeys.all })
    queryClient.invalidateQueries({
      predicate: (query) =>
        query.queryKey[0] === "tadazz-site" && query.queryKey[2] === "games",
    })

    if (!autoSaving.current) {
      toast.success(t(messageKey))
    }
  }

  const { mutateAsync: create, isPending: isCreating } = useMutation({
    mutationFn: createQuizz,
    onError,
  })

  const { mutateAsync: update, isPending: isUpdating } = useMutation({
    mutationFn: updateQuizz,
    onError,
  })

  const submitSave = (event?: BaseSyntheticEvent) =>
    handleSubmit(
      async (values) => {
        setSaveFailed(false)

        if (extrasStatus !== "ready" || pendingDraft) {
          toast.error(
            t(
              extrasStatus === "loading"
                ? "common:loading"
                : "extensions:errors.loadQuizFailed",
            ),
          )

          return
        }

        if (draftConflict) {
          setConflict(draftConflict)

          return
        }

        const submitted = captureStudioSnapshot()
        // A newly created quiz can still have newer in-flight local edits.
        // Reuse the returned identity on retry rather than creating a duplicate.

        if (extras && targetQuizId) {
          try {
            const baseDigest = computeCanonicalBaseDigest(values)
            const client = new CompositeApiClient({
              getAuthToken: () => localStorage.getItem("token"),
            })
            const res = await client.saveQuizComposite(targetQuizId, {
              expectedRevision: latestRevisionRef.current ?? extras.revision,
              quizz: values,
              extras: {
                ...extras,
                revision: latestRevisionRef.current ?? extras.revision,
                baseDigest,
                questionIds,
              },
            })
            latestRevisionRef.current = res.revision
            setExtras((prev) =>
              prev
                ? {
                    ...prev,
                    revision: res.revision,
                    baseDigest: res.baseDigest,
                  }
                : null,
            )
            onSaved("quizz:quizzUpdated", submitted, res)

            return
          } catch (err: unknown) {
            if (err instanceof RevisionConflictError) {
              setSaveFailed(true)
              setConflict({
                serverRevision: err.currentRevision,
                expectedRevision: err.expectedRevision,
              })

              return
            }

            onError(err as Error)

            return
          }
        }

        if (extras && !quizzId) {
          try {
            const baseDigest = computeCanonicalBaseDigest(values)
            const client = new CompositeApiClient({
              getAuthToken: () => localStorage.getItem("token"),
            })
            const res = await client.createQuizComposite({
              quizz: values,
              extras: {
                ...extras,
                quizId: extras.quizId || "temp-new",
                baseDigest,
                questionIds,
              },
            })
            latestRevisionRef.current = res.revision
            setExtras((prev) =>
              prev
                ? {
                    ...prev,
                    quizId: res.quizId,
                    revision: res.revision,
                    baseDigest: res.baseDigest,
                  }
                : null,
            )
            onSaved("quizz:quizzSaved", submitted, res)

            return
          } catch (err: unknown) {
            onError(err as Error)

            return
          }
        }

        try {
          if (quizzId) {
            await update({ id: quizzId, json: values })
            onSaved("quizz:quizzUpdated", submitted)
          } else {
            await create(values)
            onSaved("quizz:quizzSaved", submitted)
          }
        } catch {
          // The mutation's onError handler reports the failure. Keep the form editable.
        }
      },
      (invalid) => {
        setSaveFailed(true)

        if (!Array.isArray(invalid.questions)) {
          return
        }

        const index = invalid.questions.findIndex(Boolean)

        if (index >= 0) {
          setActiveTab("questions")

          const item = timeline.find(
            (entry) =>
              entry.kind === "question" &&
              entry.questionId === questionIds[index],
          )

          if (item) {
            selectTimelineItem(item.id)
          } else {
            setCurrentIndex(index)
          }
        }
      },
    )(event)

  const handleSave = async (event?: BaseSyntheticEvent) => {
    if (activeSavePromise.current) {
      if (autoSaving.current) {
        return
      }

      await activeSavePromise.current
    }

    const run = Promise.resolve(submitSave(event))
    activeSavePromise.current = run

    try {
      await run
    } finally {
      if (activeSavePromise.current === run) {
        activeSavePromise.current = null
      }
    }
  }

  // Autosave only an existing identity, through the same revision/conflict path.
  // Recovery decisions and conflicts always require the user's existing dialog.
  const saveFromAutoEffect = useEffectEvent(() => handleSave())
  const content = JSON.stringify([watchedValues, extras])
  useEffect(() => {
    if (
      !targetQuizId ||
      !hasUnsavedChanges ||
      extrasStatus !== "ready" ||
      pendingDraft ||
      draftConflict ||
      conflict ||
      isSubmitting ||
      content === lastAutoAttempt.current
    ) {
      return
    }

    const timer = window.setTimeout(() => {
      if (activeSavePromise.current) {
        return
      }

      lastAutoAttempt.current = content
      autoSaving.current = true
      void saveFromAutoEffect().finally(() => {
        autoSaving.current = false
      })
    }, 1400)

    return () => window.clearTimeout(timer)
  }, [
    content,
    targetQuizId,
    hasUnsavedChanges,
    extrasStatus,
    pendingDraft,
    draftConflict,
    conflict,
    isSubmitting,
  ])

  const handleReloadConflict = async () => {
    if (!targetQuizId) {
      return
    }

    try {
      const client = new CompositeApiClient()
      const res = await client.getQuizComposite(targetQuizId)
      const latestQuizz = await unwrap(
        api.quizz[":id"].$get({ param: { id: targetQuizId } }),
      )

      queryClient.setQueryData(quizzKeys.detail(targetQuizId), latestQuizz)

      reset({
        gameMode: latestQuizz.gameMode,
        subject: latestQuizz.subject,
        questions: latestQuizz.questions,
      })

      const loadedExtras =
        res.exists && res.extras
          ? res.extras
          : createDefaultQuizExtrasV2(
              targetQuizId,
              latestQuizz.questions.map(() => generateQuestionId()),
              computeCanonicalBaseDigest(latestQuizz),
            )
      latestRevisionRef.current = loadedExtras.revision
      setExtras(loadedExtras)
      setQuestionIds?.(loadedExtras.questionIds)
      acceptExtrasBaseline(loadedExtras)
      clearStudioHistory()
      acceptReloadedDraft({
        values: {
          gameMode: latestQuizz.gameMode,
          subject: latestQuizz.subject,
          questions: latestQuizz.questions,
        },
        questionIds: loadedExtras.questionIds,
        extras: loadedExtras,
        selectedTimelineId: isQuizExtrasV2(loadedExtras)
          ? (loadedExtras.timeline[0]?.id ?? null)
          : null,
        currentIndex: 0,
      })

      setConflict(null)
      setSaveFailed(false)
      toast.success(
        t(
          "extensions:errors.loadQuizSuccess",
          "Loaded latest quiz from server",
        ),
      )
    } catch {
      toast.error(
        t("extensions:errors.loadQuizFailed", "Failed to reload quiz"),
      )
    }
  }

  const handleForceOverwriteConflict = () =>
    handleSubmit(async (currentValues) => {
      if (!targetQuizId || !extras) {
        return
      }

      const submitted = captureStudioSnapshot()

      try {
        const baseDigest = computeCanonicalBaseDigest(currentValues)
        const client = new CompositeApiClient({
          getAuthToken: () => localStorage.getItem("token"),
        })
        // Force overwrite with expectedRevision: null and fresh baseDigest matching current form values
        const res = await client.saveQuizComposite(targetQuizId, {
          expectedRevision: null,
          quizz: currentValues,
          extras: {
            ...extras,
            baseDigest,
            questionIds,
          },
        })
        setExtras((prev) =>
          prev
            ? {
                ...prev,
                revision: res.revision,
                baseDigest: res.baseDigest,
              }
            : null,
        )
        setConflict(null)
        onSaved("quizz:quizzUpdated", submitted, res)
      } catch (err: unknown) {
        onError(err as Error)
      }
    })()

  return {
    control,
    hasUnsavedChanges,
    saveFailed,
    isNew: !targetQuizId,
    savedQuizId: targetQuizId,
    isSaving: isSubmitting || isCreating || isUpdating,
    canSave: extrasStatus === "ready" && !pendingDraft,
    navigationBlocked: navigationBlocker.status === "blocked",
    cancelNavigation: () => navigationBlocker.reset?.(),
    confirmNavigation: () => {
      discardCurrentDraft()
      clearStudioHistory()
      allowNavigation.current = true
      navigationBlocker.proceed?.()
    },
    conflict,
    setConflict,
    handleExit,
    handleSave,
    handleReloadConflict,
    handleForceOverwriteConflict,
  }
}
