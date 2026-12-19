import fs from "node:fs"
import type { ActivityGameInsight } from "@razzia/common/types/activity"
import { readSidecar } from "@razzia/extensions/server"
import { getQuizz, getPath } from "./config"
import { accountsEnabled, withAccountSync } from "./account-scope"
import { getAccountDb } from "./account-db"
import type { ActivityScope } from "./activity-store"
import { stripAsciiControls } from "./activity-text"

type Subject = { kind: "account" | "client"; id: string; tenantId: string }

/** Gallery receipts are existing owner-scoped provenance, not a title-based guess. */
function templateReceipts(): Map<string, string> {
  const result = new Map<string, string>()
  const folder = getPath("extensions/gallery-installs")
  try {
    // Bounded read, and never follow a symlink or derive paths from request input.
    if (!fs.lstatSync(folder, { throwIfNoEntry: false })?.isDirectory()) {
      return result
    }
    for (const file of fs.readdirSync(folder).slice(0, 200)) {
      if (!/^[a-z0-9-]{1,80}\.json$/u.test(file)) continue
      const path = getPath(`extensions/gallery-installs/${file}`)
      try {
        const stat = fs.lstatSync(path, { throwIfNoEntry: false })
        if (!stat?.isFile() || stat.size > 4096) continue
        const receipt = JSON.parse(fs.readFileSync(path, "utf8")) as Record<
          string,
          unknown
        >
        if (
          (receipt.version === 1 || receipt.version === 2) &&
          typeof receipt.quizId === "string" &&
          /^[A-Za-z0-9_-]{1,160}$/u.test(receipt.quizId) &&
          typeof receipt.catalogueId === "string" &&
          `${receipt.catalogueId}.json` === file
        ) {
          result.set(receipt.quizId, receipt.catalogueId)
        }
      } catch {
        // Invalid/missing receipts are unknown, not evidence of a template.
      }
    }
  } catch {
    // Unavailable provenance must not prevent the activity summary.
  }
  return result
}

/** Current metadata only. No question/answer/notes/media/personal roster is returned. */
export function enrichActivityGames(
  items: ActivityGameInsight[],
  subject: Subject,
  scope: ActivityScope,
): ActivityGameInsight[] {
  if (
    !items.length ||
    !accountsEnabled() ||
    (scope.tenants && !scope.tenants.includes(subject.tenantId)) ||
    (subject.kind === "account" && subject.id !== subject.tenantId)
  ) {
    return items
  }
  const db = getAccountDb()
  if (!db.prepare("SELECT id FROM accounts WHERE id=?").get(subject.tenantId)) {
    return items
  }
  const allowed =
    subject.kind === "client"
      ? new Set(
          db
            .prepare(
              "SELECT g.quiz_id FROM managed_client_games g JOIN managed_clients c ON c.id=g.client_id WHERE c.id=? AND c.owner_id=?",
            )
            .all(subject.id, subject.tenantId)
            .map((r) => String(r.quiz_id)),
        )
      : new Set(items.map((item) => item.quizId))
  if (!items.some((item) => allowed.has(item.quizId))) return items

  return withAccountSync(subject.tenantId, () => {
    const owned = new Map(
      getQuizz()
        .filter((quiz) => allowed.has(quiz.id))
        .map((quiz) => [quiz.id, quiz]),
    )
    const receipts = templateReceipts()
    return items.map((item) => {
      const quiz = owned.get(item.quizId)
      if (!quiz) return item
      const extras = readSidecar(getPath, quiz.id, { readOnly: true })
      const saved =
        extras?.schemaVersion === 2 && extras.quizId === quiz.id
          ? extras
          : undefined
      const questionTypes = new Map<string, number>()
      for (const question of quiz.questions) {
        questionTypes.set(
          question.type,
          (questionTypes.get(question.type) ?? 0) + 1,
        )
      }
      return {
        ...item,
        templateId: item.templateId ?? receipts.get(quiz.id) ?? null,
        saved: {
          title: stripAsciiControls(quiz.subject).trim().slice(0, 200),
          questionCount: quiz.questions.length,
          questionTypes: [...questionTypes].map(([type, count]) => ({
            type,
            count,
          })),
          sceneCount: saved
            ? saved.timeline.filter((entry) => entry.kind !== "question").length
            : null,
          themeId: saved?.defaults.showTheme?.id ?? null,
          customComposition: Boolean(saved?.defaults.showComposition),
        },
      }
    })
  })
}
