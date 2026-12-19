import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { DatabaseSync } from "node:sqlite"
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import type { ActivityGameInsight } from "@razzia/common/types/activity"

const fixtures = vi.hoisted(() => ({
  db: undefined as DatabaseSync | undefined,
  root: "",
  owner: "11111111-1111-4111-8111-111111111111",
  outside: "22222222-2222-4222-8222-222222222222",
  reads: 0,
}))
vi.mock("./account-db", () => ({ getAccountDb: () => fixtures.db }))
vi.mock("./config", async () => {
  const { activeAccount } = await import("./account-scope")
  return {
    getPath: (path: string) => join(fixtures.root, path),
    getQuizz: () => {
      fixtures.reads++
      if (activeAccount() !== fixtures.owner) throw new Error("Wrong owner")
      return [
        {
          id: "quiz-a",
          subject: "Customer game",
          questions: [
            {
              type: "single",
              question: "PRIVATE QUESTION",
              solutions: ["PRIVATE ANSWER"],
            },
            { type: "single", question: "PRIVATE SECOND QUESTION" },
          ],
        },
        { id: "quiz-b", subject: "Unassigned game", questions: [] },
      ]
    },
  }
})
vi.mock("@razzia/extensions/server", () => ({
  readSidecar: (_path: unknown, id: string) => ({
    schemaVersion: 2,
    quizId: id,
    defaults: { showTheme: { id: "staff-party" } },
    timeline: [{ kind: "question" }, { kind: "question" }, { kind: "scene" }],
    roster: ["PRIVATE PHONE"],
  }),
}))

import { enrichActivityGames } from "./activity-games"

const row = (quizId: string): ActivityGameInsight => ({
  quizId,
  lastActivityAt: "2026-12-19T00:00:00.000Z",
  created: 1,
  saves: 0,
  previews: 0,
  liveRooms: 0,
  liveStarted: 0,
  liveEnded: 0,
  liveCompleted: 0,
  peakParticipants: null,
  maxRecordedItems: null,
  templateId: null,
  saved: null,
})

beforeEach(() => {
  vi.stubEnv("TADAZZ_ACCOUNTS_ENABLED", "true")
  fixtures.reads = 0
  fixtures.db = new DatabaseSync(":memory:")
  fixtures.db.exec(`CREATE TABLE accounts(id TEXT);
    CREATE TABLE managed_clients(id TEXT,owner_id TEXT);
    CREATE TABLE managed_client_games(client_id TEXT,quiz_id TEXT);
    INSERT INTO accounts VALUES('${fixtures.owner}'),('${fixtures.outside}');
    INSERT INTO managed_clients VALUES('client-a','${fixtures.owner}'),('client-b','${fixtures.outside}');
    INSERT INTO managed_client_games VALUES('client-a','quiz-a'),('client-b','quiz-b');`)
  fixtures.root = mkdtempSync(join(tmpdir(), "activity-game-metadata-"))
  mkdirSync(join(fixtures.root, "extensions", "gallery-installs"), {
    recursive: true,
  })
  writeFileSync(
    join(fixtures.root, "extensions", "gallery-installs", "staff-party.json"),
    JSON.stringify({
      version: 1,
      catalogueId: "staff-party",
      quizId: "quiz-a",
    }),
  )
})
afterEach(() => {
  fixtures.db?.close()
  rmSync(fixtures.root, { recursive: true, force: true })
  vi.unstubAllEnvs()
})

describe("customer game metadata scope", () => {
  it("projects only current metadata for currently assigned games", () => {
    const items = enrichActivityGames(
      [row("quiz-a"), row("quiz-b")],
      { kind: "client", id: "client-a", tenantId: fixtures.owner },
      { tenants: [fixtures.owner] },
    )
    expect(items[0]).toMatchObject({
      templateId: "staff-party",
      saved: {
        title: "Customer game",
        questionCount: 2,
        questionTypes: [{ type: "single", count: 2 }],
        sceneCount: 1,
        themeId: "staff-party",
        customComposition: false,
      },
    })
    expect(items[1].saved).toBeNull()
    expect(JSON.stringify(items)).not.toContain("PRIVATE")
  })
  it("does not read games for an unscoped tenant or another tenant's client", () => {
    const items = [row("quiz-a")]
    expect(
      enrichActivityGames(
        items,
        { kind: "account", id: fixtures.owner, tenantId: fixtures.owner },
        { tenants: [fixtures.outside] },
      ),
    ).toEqual(items)
    expect(
      enrichActivityGames(
        items,
        { kind: "client", id: "client-b", tenantId: fixtures.owner },
        { tenants: [fixtures.owner] },
      ),
    ).toEqual(items)
    expect(fixtures.reads).toBe(0)
  })
})
