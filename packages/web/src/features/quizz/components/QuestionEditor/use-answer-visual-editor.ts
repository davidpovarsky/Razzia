// oxlint-disable typescript/no-unnecessary-condition -- Preserve runtime guards for sparse legacy/authored snapshots at the extension boundary.
import type { UploadedMedia } from "@razzia/common/types/game"
import type { AnswerDisplay, AnswerVisual } from "@razzia/extensions/core"
import { useQuizzEditor } from "@razzia/web/features/quizz/contexts/quizz-editor-context"
import { useState } from "react"
import { useTranslation } from "react-i18next"

export function useAnswerVisualEditor() {
  const { t } = useTranslation()
  const {
    currentQuestion,
    currentQuestionId,
    currentIndex,
    updateQuestion,
    extras,
    setExtras,
  } = useQuizzEditor()
  const { answers } = currentQuestion
  const [pickingAnswerIdx, setPickingAnswerIdx] = useState<number | null>(null)
  // A display choice without media is an editor interaction, not a valid
  // persisted answer. Keep it out of extras until the image is selected so
  // saving and the theme's native preview always receive complete answers.
  const [pendingVisuals, setPendingVisuals] = useState<
    Record<string, Record<number, AnswerVisual>>
  >({})
  const setPendingVisual = (idx: number, visual: AnswerVisual | null) => {
    if (!currentQuestionId) {
      return
    }
    setPendingVisuals((prev) => {
      const question = { ...prev[currentQuestionId] }

      if (visual) {
        question[idx] = visual
      } else {
        delete question[idx]
      }
      return { ...prev, [currentQuestionId]: question }
    })
  }
  const currentPerQ =
    currentQuestionId && extras?.perQuestion
      ? extras.perQuestion[currentQuestionId]
      : undefined
  const answerVisuals: AnswerVisual[] = currentPerQ?.answerVisuals ?? []

  const getVisualForAnswer = (idx: number): AnswerVisual | undefined =>
    (currentQuestionId
      ? pendingVisuals[currentQuestionId]?.[idx]
      : undefined) ?? answerVisuals.find((v) => v.answerIndex === idx)

  const upsertAnswerVisual = (
    idx: number,
    updater: (prev: AnswerVisual) => AnswerVisual | null,
  ) => {
    if (!currentQuestionId) {
      return
    }

    setExtras((prev) => {
      if (!prev) {
        return prev
      }

      const existingPerQ = prev.perQuestion ?? {}
      const existingItem = existingPerQ[currentQuestionId] ?? {}
      const currentList = [...(existingItem.answerVisuals ?? [])]
      const foundIdx = currentList.findIndex((v) => v.answerIndex === idx)
      const baseVisual: AnswerVisual =
        foundIdx >= 0
          ? currentList[foundIdx]
          : {
              answerIndex: idx,
              display: "text",
              alt:
                answers[idx]?.trim() ||
                t("extensions:visuals.optionLabel", { index: idx + 1 }),
            }

      const nextVisual = updater(baseVisual)
      let nextList: AnswerVisual[] = []

      if (!nextVisual || (nextVisual.display === "text" && !nextVisual.url)) {
        nextList = currentList.filter((v) => v.answerIndex !== idx)
      } else if (foundIdx >= 0) {
        nextList = currentList.map((v, i) => (i === foundIdx ? nextVisual : v))
      } else {
        nextList = [...currentList, nextVisual].sort(
          (a, b) => a.answerIndex - b.answerIndex,
        )
      }

      return {
        ...prev,
        perQuestion: {
          ...existingPerQ,
          [currentQuestionId]: {
            ...existingItem,
            answerVisuals: nextList,
          },
        },
      }
    })
  }

  const handleSelectAnswerMedia = (item: UploadedMedia) => {
    if (
      pickingAnswerIdx === null ||
      pickingAnswerIdx >= answers.length ||
      item.type !== "image"
    ) {
      return
    }

    const idx = pickingAnswerIdx
    const existingText = (answers[idx] ?? "").trim()
    const fallbackLabel =
      existingText ||
      item.name.replace(/\.[^.]+$/u, "") ||
      t("extensions:visuals.optionLabel", { index: idx + 1 })

    if (!existingText) {
      const nextAnswers = [...answers]
      nextAnswers[idx] = fallbackLabel
      updateQuestion(currentIndex, { answers: nextAnswers })
    }

    const requested = getVisualForAnswer(idx)
    upsertAnswerVisual(idx, (prev) => ({
      ...prev,
      answerIndex: idx,
      display:
        requested?.display && requested.display !== "text"
          ? requested.display
          : "both",
      url: item.url,
      alt: requested?.alt?.trim() ? requested.alt : fallbackLabel,
    }))
    setPendingVisual(idx, null)
    setPickingAnswerIdx(null)
  }

  const handleDisplayModeChange = (idx: number, mode: AnswerDisplay) => {
    const visual = getVisualForAnswer(idx)

    if (mode !== "text" && !visual?.url) {
      setPendingVisual(idx, {
        answerIndex: idx,
        display: mode,
        alt:
          visual?.alt?.trim() ||
          answers[idx]?.trim() ||
          t("extensions:visuals.optionLabel", { index: idx + 1 }),
      })

      return
    }

    setPendingVisual(idx, null)

    if (mode === "image" && !(answers[idx] ?? "").trim()) {
      const visual = getVisualForAnswer(idx)
      // oxlint-disable-next-line typescript/prefer-nullish-coalescing -- Blank alt text must fall back to the option label.
      const fallback =
        visual?.alt?.trim() ||
        t("extensions:visuals.optionLabel", { index: idx + 1 })
      const nextAnswers = [...answers]
      nextAnswers[idx] = fallback
      updateQuestion(currentIndex, { answers: nextAnswers })
    }

    upsertAnswerVisual(idx, (prev) => ({
      ...prev,
      display: mode,
      // oxlint-disable-next-line typescript/prefer-nullish-coalescing -- Blank labels intentionally use the next nonempty candidate.
      alt:
        prev.alt?.trim() ||
        answers[idx]?.trim() ||
        t("extensions:visuals.optionLabel", { index: idx + 1 }),
    }))
  }

  const handleRemoveAnswerImage = (idx: number) => {
    const visual = getVisualForAnswer(idx)
    setPendingVisual(idx, visual ? { ...visual, url: undefined } : null)
    upsertAnswerVisual(idx, (prev) => ({
      ...prev,
      display: "text",
      url: undefined,
    }))
  }

  const handleAltChange = (idx: number, nextAlt: string) => {
    const visual = getVisualForAnswer(idx)

    if (visual && !visual.url && visual.display !== "text") {
      setPendingVisual(idx, { ...visual, alt: nextAlt })

      return
    }

    upsertAnswerVisual(idx, (prev) => ({
      ...prev,
      alt: nextAlt,
    }))
  }

  // Persisted visuals are remapped in the same history transaction as the
  // answers. Remap only transient media-picker state here.
  const remapPendingAnswerVisuals = (removedIndex: number) => {
    if (currentQuestionId) {
      setPendingVisuals((prev) => ({
        ...prev,
        [currentQuestionId]: Object.fromEntries(
          Object.entries(prev[currentQuestionId] ?? {})
            .filter(([index]) => Number(index) !== removedIndex)
            .map(([index, visual]) => {
              const oldIndex = Number(index)
              const answerIndex =
                oldIndex > removedIndex ? oldIndex - 1 : oldIndex

              return [answerIndex, { ...visual, answerIndex }]
            }),
        ),
      }))
    }

    setPickingAnswerIdx((prev) => {
      if (prev === null || prev === removedIndex) {
        return null
      }
      return prev > removedIndex ? prev - 1 : prev
    })
  }

  return {
    pickingAnswerIdx,
    setPickingAnswerIdx,
    getVisualForAnswer,
    handleSelectAnswerMedia,
    handleDisplayModeChange,
    handleRemoveAnswerImage,
    handleAltChange,
    remapPendingAnswerVisuals,
  }
}
