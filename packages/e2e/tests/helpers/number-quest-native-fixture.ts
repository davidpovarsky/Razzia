/* oxlint-disable no-await-in-loop -- Native revisions are serialized. */
import {
  expect,
  type APIRequestContext,
  type APIResponse,
} from "@playwright/test"
import { createHash, randomUUID } from "node:crypto"
import type { QuizzValidated } from "../../../common/src/validators/quizz"
import type {
  AuthoredCard,
  TadaShowV1,
} from "../../../../extensions/src/core/show-authoring-schema"

export async function json<T>(response: APIResponse): Promise<T> {
  expect(response.ok(), `${response.status()} ${await response.text()}`).toBe(
    true,
  )
  return response.json() as Promise<T>
}
export const digest = (value: unknown) =>
  createHash("sha256").update(JSON.stringify(value)).digest("hex")
type NativeGame = {
  quizId: string
  revision: number
  authoredShowJson: string
}
export type Question = Extract<AuthoredCard, { kind: "quiz" | "survey" }>
const isQuestion = (card: AuthoredCard): card is Question =>
  card.kind === "quiz" || card.kind === "survey"

/** A real saved native quiz. The catalogue source and its eight questions stay untouched. */
export async function createNumberQuestCopy(
  request: APIRequestContext,
  headers: Record<string, string>,
  locale: "en" | "he",
) {
  const sourceInstall = await json<{ quizzId: string }>(
    await request.post("/api/extensions/catalogue/number-quest/install", {
      headers,
      data: {},
    }),
  )
  const sourceQuiz = await json<QuizzValidated>(
    await request.get(`/api/quizz/${sourceInstall.quizzId}`, { headers }),
  )
  expect(sourceQuiz.questions).toHaveLength(8)
  const sourceSha256 = digest(sourceQuiz)
  const originalQuestions = structuredClone(sourceQuiz.questions)
  // The standard native create endpoint generates a fresh owner-scoped quiz ID.
  const fresh = await json<{ id: string }>(
    await request.post("/api/quizz", {
      headers,
      data: {
        gameMode: sourceQuiz.gameMode,
        subject: sourceQuiz.subject,
        questions: originalQuestions,
      },
    }),
  )
  expect(fresh.id).not.toBe(sourceInstall.quizzId)
  const path = `/api/extensions/studio-games/${fresh.id}`
  const get = () => request.get(path, { headers }).then(json<NativeGame>)
  let state = await get()
  const initial = JSON.parse(state.authoredShowJson) as TadaShowV1
  expect(initial.cards.filter(isQuestion)).toHaveLength(8)
  expect(initial.cards).toHaveLength(8)
  const originals = initial.cards.filter(isQuestion)
  const originalAuthoredSha256 = digest(originals)
  const edit = async (patch: Record<string, unknown>) => {
    await json(
      await request.post(`${path}/edit`, {
        headers,
        data: {
          expectedRevision: state.revision,
          idempotencyKey: randomUUID(),
          patch,
        },
      }),
    )
    state = await get()
  }
  const words =
    locale === "he"
      ? {
          title: "מסע המספרים",
          customTitle: "ערב מסע המספרים של המשפחה והחברים — חושבים ונהנים יחד",
          subtitle:
            "כותרת אישית וכותרת משנה נשמרות מתחת לעטיפה המקורית, בלי לכסות את שם המשחק שבתמונה.",
          round: "מגלים את המספרים יחד — סבב של חשיבה, סקרנות ושיתוף פעולה",
          closing: "תודה לכל המשתתפים — ממשיכים לגלות, לחשוב ולשחק יחד",
          leaders: "הניקוד האמיתי של המשתתפים",
          q2: "איזו משתי האפשרויות שווה לשמונה?",
          a2: ["ארבע ועוד ארבע", "שלוש ועוד ארבע"],
          q3: "כשאתם פותרים חידה ארוכה במיוחד, איזו דרך עוזרת לכם להסביר את הפתרון לחברים כך שכולם יוכלו להשתתף ולהבין?",
          a3: [
            "מציירים את השלבים ומסבירים כל פעולה במילים ברורות",
            "בודקים דוגמה קטנה ורק אז חוזרים לשאלה המלאה",
            "משתפים רעיונות ושומעים כמה דרכים שונות להגיע לפתרון",
          ],
          q5: "איזו מחמש האפשרויות היא המספר הראשוני שתים עשרה פחות אחד?",
          a5: ["שמונה", "תשע", "עשר", "אחת עשרה", "שתים עשרה"],
        }
      : {
          title: "Number Quest",
          customTitle:
            "Our family and friends’ Number Quest evening — discover and celebrate together",
          subtitle:
            "A personal title and subtitle stay below the original cover, with its integrated game title fully visible.",
          round:
            "Discover the numbers together — a round of curiosity and teamwork",
          closing:
            "Thank you for joining the quest — keep discovering and playing together",
          leaders: "The participants’ actual scores",
          q2: "Which of these two expressions equals eight?",
          a2: ["Four plus four", "Three plus four"],
          q3: "When a number puzzle takes several steps, which approach helps you explain the solution clearly so everyone in the team can understand and take part?",
          a3: [
            "Draw the steps and explain each operation in clear, familiar words",
            "Check a smaller example before returning to the complete question",
            "Share ideas and compare several different ways of reaching the solution",
          ],
          q5: "Which of these five options is the prime number one less than twelve?",
          a5: ["Eight", "Nine", "Ten", "Eleven", "Twelve"],
        }
  const answers = (texts: string[]) =>
    texts.map((text) => ({ text, display: "text" as const }))
  const cards = [
    {
      key: "nq-qa-opening",
      kind: "opening",
      title: words.title,
      advance: "manual",
      durationMs: 1500,
    },
    {
      key: "nq-qa-custom-opening",
      kind: "opening",
      title: words.customTitle,
      subtitle: words.subtitle,
      advance: "manual",
      durationMs: 1500,
    },
    {
      key: "nq-qa-round",
      kind: "transition",
      title: words.round,
      advance: "manual",
      durationMs: 1500,
    },
    {
      key: "nq-qa-two",
      kind: "quiz",
      questionType: "single",
      question: words.q2,
      answers: answers(words.a2),
      correctAnswers: [1],
      timeSeconds: 120,
      cooldownSeconds: originals[0].cooldownSeconds,
      maxPoints: 1000,
      penalty: 0,
    },
    {
      key: "nq-qa-three",
      kind: "survey",
      questionType: "single",
      question: words.q3,
      answers: answers(words.a3),
      correctAnswers: [],
      timeSeconds: 120,
      cooldownSeconds: originals[0].cooldownSeconds,
      maxPoints: 0,
      penalty: 0,
    },
    {
      key: "nq-qa-five",
      kind: "quiz",
      questionType: "single",
      question: words.q5,
      answers: answers(words.a5),
      correctAnswers: [4],
      timeSeconds: 120,
      cooldownSeconds: originals[0].cooldownSeconds,
      maxPoints: 1000,
      penalty: 0,
    },
    {
      key: "nq-qa-leaders",
      kind: "leaderboard",
      title: words.leaders,
      advance: "manual",
      durationMs: 1500,
    },
    {
      key: "nq-qa-closing",
      kind: "closing",
      title: words.closing,
      advance: "manual",
      durationMs: 1500,
    },
  ]
  for (const card of cards) {
    const current = JSON.parse(state.authoredShowJson) as TadaShowV1
    await edit({
      kind: "add-card",
      afterCardKey: current.cards.at(-1)!.key,
      cardJson: JSON.stringify(card),
    })
  }
  const authored = JSON.parse(state.authoredShowJson) as TadaShowV1
  const keyFor = (label: string) => {
    const card = authored.cards.find((item) =>
      isQuestion(item)
        ? item.question === label
        : "title" in item && item.title === label,
    )
    if (!card) throw new Error(`Native saved card is absent: ${label}`)
    return card.key
  }
  await edit({
    kind: "reorder-cards",
    cardKeys: [
      keyFor(words.title),
      keyFor(words.customTitle),
      keyFor(words.round),
      originals[0].key,
      keyFor(words.q2),
      keyFor(words.q3),
      keyFor(words.q5),
      ...originals.slice(1).map((card) => card.key),
      keyFor(words.leaders),
      keyFor(words.closing),
    ],
  })
  const finalShow = JSON.parse(state.authoredShowJson) as TadaShowV1
  const byKey = new Map(finalShow.cards.map((card) => [card.key, card]))
  expect(digest(originals.map((card) => byKey.get(card.key)))).toBe(
    originalAuthoredSha256,
  )
  expect(
    digest(
      await json(
        await request.get(`/api/quizz/${sourceInstall.quizzId}`, { headers }),
      ),
    ),
  ).toBe(sourceSha256)
  return {
    quizId: fresh.id,
    sourceQuizId: sourceInstall.quizzId,
    sourceSha256,
    originalAuthoredSha256,
    originalQuestions,
    originals,
    words,
    questions: finalShow.cards.filter(isQuestion),
  }
}
