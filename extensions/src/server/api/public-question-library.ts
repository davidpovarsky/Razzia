import {
  getPublicDemo,
  publicDemoCatalogue,
} from "../../core/show-library/public-demo-catalogue"
import {
  celebrationGame,
  celebrationShow,
} from "../../core/show-library/celebration-games"
import type {
  AuthoredQuizCard,
  AuthoredSurveyCard,
} from "../../core/show-authoring-schema"

type QuestionCard = AuthoredQuizCard | AuthoredSurveyCard

// Only the explicitly published catalogue is traversed. No account reads.
// Server-only answer keys; dependent media and unverified personal examples
// are listed, but cannot be imported as standalone questions.
export function readPublicQuestionLibrary() {
  return publicDemoCatalogue.flatMap((metadata) => {
    const demo = getPublicDemo(metadata.id)

    if (!demo) {
      return []
    }

    const celebration = celebrationGame(metadata.id)
    const show = celebration
      ? celebrationShow(celebration, { editable: true })
      : demo.show
    let number = 0

    return show.cards.flatMap((card, index) => {
      if (card.kind !== "quiz" && card.kind !== "survey") {
        return []
      }

      number += 1
      const before = index > 0 ? show.cards.at(index - 1) : undefined
      const after = show.cards.at(index + 1)
      let reason: "linked" | "personalise" | undefined = undefined

      if (
        metadata.id === "story" ||
        before?.kind === "media" ||
        after?.kind === "media"
      ) {
        reason = "linked"
      } else if (
        celebration?.photos.includes(number) ||
        celebration?.privateKeys.includes(number) ||
        (celebration &&
          card.kind === "quiz" &&
          celebration.verifiedAnswers?.[
            String(number) as keyof typeof celebration.verifiedAnswers
          ] === undefined)
      ) {
        reason = "personalise"
      }

      // Intentionally import the content, not the source show's stage styling.
      // Preserve inline media/answer images and correctness without source theme.
      const {
        key,
        kind,
        questionType,
        question,
        category,
        note,
        media,
        answers,
        correctAnswers,
        timeSeconds,
        cooldownSeconds,
        maxPoints,
        penalty,
        options,
        reveal,
        interlude,
      } = card
      const content = {
        key,
        kind,
        questionType,
        question,
        category,
        note,
        media,
        answers,
        correctAnswers,
        timeSeconds,
        cooldownSeconds,
        maxPoints,
        penalty,
        options,
        reveal,
        interlude,
      } as QuestionCard

      return [
        {
          id: `${metadata.id}:${card.key}`,
          gameId: metadata.id,
          gameTitle: metadata.title,
          question: card.question,
          kind: card.kind,
          reason,
          ...(reason ? {} : { card: content }),
        },
      ]
    })
  })
}
