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
  // Both editor modes key this component by question ID. The pending mode is
  // only a picker intent until an image can be saved with it.
  const [pendingVisual, setPendingVisual] = useState<AnswerVisual | null>(null)
  const answerVisuals =
    extras?.perQuestion?.[currentQuestionId]?.answerVisuals ?? []
  const getVisualForAnswer = (idx: number): AnswerVisual | undefined =>
    pendingVisual?.answerIndex === idx
      ? pendingVisual
      : answerVisuals.find((visual) => visual.answerIndex === idx)

  const clearPendingVisual = (idx: number) => {
    setPendingVisual((pending) =>
      pending?.answerIndex === idx ? null : pending,
    )
  }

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
      const currentList = existingItem.answerVisuals ?? []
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
        if (foundIdx < 0) {
          return prev
        }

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

  const closeAnswerMedia = () => {
    if (pickingAnswerIdx !== null) {
      clearPendingVisual(pickingAnswerIdx)
    }

    setPickingAnswerIdx(null)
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
      display: requested?.display ?? "both",
      url: item.url,
      alt: requested?.alt?.trim() ? requested.alt : fallbackLabel,
    }))
    closeAnswerMedia()
  }

  const handleDisplayModeChange = (idx: number, mode: AnswerDisplay) => {
    const visual = getVisualForAnswer(idx)

    if (mode !== "text" && !visual?.url) {
      setPendingVisual({
        answerIndex: idx,
        display: mode,
        alt:
          visual?.alt?.trim() ||
          answers[idx]?.trim() ||
          t("extensions:visuals.optionLabel", { index: idx + 1 }),
      })

      return
    }

    clearPendingVisual(idx)

    if (mode === "image" && !(answers[idx] ?? "").trim()) {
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
    clearPendingVisual(idx)
    upsertAnswerVisual(idx, () => null)
  }

  const handleAltChange = (idx: number, nextAlt: string) => {
    upsertAnswerVisual(idx, (prev) =>
      prev.url ? { ...prev, alt: nextAlt } : prev,
    )
  }

  // Persisted visuals are remapped in the same history transaction as the
  // answers. Remap only transient media-picker state here.
  const remapPendingAnswerVisuals = (removedIndex: number) => {
    setPendingVisual((pending) => {
      if (!pending || pending.answerIndex === removedIndex) {
        return null
      }

      return pending.answerIndex > removedIndex
        ? { ...pending, answerIndex: pending.answerIndex - 1 }
        : pending
    })

    setPickingAnswerIdx((prev) => {
      if (prev === null || prev === removedIndex) {
        return null
      }

      return prev > removedIndex ? prev - 1 : prev
    })
  }

  return {
    pickingAnswerIdx,
    openAnswerMedia: setPickingAnswerIdx,
    closeAnswerMedia,
    getVisualForAnswer,
    handleSelectAnswerMedia,
    handleDisplayModeChange,
    handleRemoveAnswerImage,
    handleAltChange,
    remapPendingAnswerVisuals,
  }
}
