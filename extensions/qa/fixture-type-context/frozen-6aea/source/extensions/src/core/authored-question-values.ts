// Choice cards use one-based authored indices; native estimates use raw numbers.
// Older v1 estimation documents carried a nonempty choice array and the same
// one-based wire convention. Keep that reversible legacy representation intact.
// Empty-answer estimation cards are the native numeric form and must never shift.
//
export function authoredQuestionSolutions(card: {
  kind: "quiz" | "survey"
  questionType: string
  answers: readonly unknown[]
  correctAnswers?: readonly number[]
}): number[] | undefined {
  if (card.kind !== "quiz" || !card.correctAnswers) {
    return undefined
  }

  return card.questionType === "estimation" && card.answers.length === 0
    ? [...card.correctAnswers]
    : card.correctAnswers.map((value) => value - 1)
}
