import type { RuntimeSnapshot } from "./packages/protocol"

const choice = /^\[((?:Year|Number|Tradition|Name|Location) \d{1,2})\]$/u
const inline = /\[(?:talent|job|catchphrase)\]/gu

/**
 * The Staff template marks unconfigured school details with exact authored
 * tokens. Audiences get neutral wording; the saved game keeps every token so
 * its editor still shows what to replace. Other bracketed text is untouched.
 */
export function staffAudienceText(value: string): string {
  return value.replace(choice, "$1").replace(inline, "…")
}

export function hasStaffPlaceholder(value: string): boolean {
  return staffAudienceText(value) !== value
}

/** Text only: identities, votes, scores, media and correctness stay as supplied. */
export function staffAudienceSnapshot(
  snapshot: RuntimeSnapshot,
): RuntimeSnapshot {
  if (snapshot.presentation?.editing) {
    return snapshot
  }

  const option = <T extends { label: string }>(item: T): T => ({
    ...item,
    label: staffAudienceText(item.label),
  })

  return {
    ...snapshot,
    question: staffAudienceText(snapshot.question),
    answers: snapshot.answers.map(option),
    ...(snapshot.interimResults
      ? {
          interimResults: {
            ...snapshot.interimResults,
            questionText: staffAudienceText(
              snapshot.interimResults.questionText,
            ),
            options: snapshot.interimResults.options.map(option),
          },
        }
      : {}),
    ...(snapshot.answerRecap
      ? {
          answerRecap: {
            ...snapshot.answerRecap,
            items: snapshot.answerRecap.items.map((item) => ({
              ...item,
              questionText: staffAudienceText(item.questionText),
              winningOptions: item.winningOptions.map(option),
              ...(item.correctOptions
                ? { correctOptions: item.correctOptions.map(option) }
                : {}),
            })),
          },
        }
      : {}),
  }
}

/**
 * The Staff theme draws its own folders, clock and room from embedded files.
 * It also paints every slot it is offered, so the platform's inventory of that
 * same artwork must not reach it as if it were media on the question.
 */
export function staffStageSnapshot(snapshot: RuntimeSnapshot): RuntimeSnapshot {
  return staffAudienceSnapshot({
    ...snapshot,
    ...(snapshot.mediaSlots
      ? {
          mediaSlots: snapshot.mediaSlots.filter(
            (slot) => !slot.key.startsWith("theme-media:"),
          ),
        }
      : {}),
  })
}

interface AudienceScene {
  kind: string
  question?: { question: string; options: Array<{ label: string }> }
  answers?: string[]
  fullQuestion?: string
}

/** Existing copies on the built-in Staff theme render through the native stage. */
export function staffAudienceScene<T extends { kind: string }>(
  scene: T,
  themeId: string,
): T {
  const { question, answers, fullQuestion } = scene as AudienceScene

  if (themeId !== "staff-party" || !question) {
    return scene
  }

  return {
    ...scene,
    question: {
      ...question,
      question: staffAudienceText(question.question),
      options: question.options.map((option) => ({
        ...option,
        label: staffAudienceText(option.label),
      })),
    },
    ...(answers ? { answers: answers.map(staffAudienceText) } : {}),
    ...(fullQuestion ? { fullQuestion: staffAudienceText(fullQuestion) } : {}),
  }
}
