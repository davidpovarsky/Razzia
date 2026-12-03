import {
  createDefaultRosterExtras,
  isQuizExtrasV2,
  projectLegacyCompat,
  type AnyQuizExtras,
  type QuizExtrasV1,
} from "@razzia/extensions/core"
import { RosterSection, TeamsSection } from "@razzia/extensions/editor"
import Button from "@razzia/web/components/Button"
import { useQuizzEditor } from "@razzia/web/features/quizz/contexts/quizz-editor-context"
import { Users } from "lucide-react"
import { useTranslation } from "react-i18next"

export const StudioParticipantsPage = () => {
  const { t } = useTranslation()
  const { extras, extrasStatus, retryExtras, setExtras } = useQuizzEditor()

  if (extrasStatus !== "ready") {
    return (
      <div className="bg-muted flex min-w-0 flex-1 flex-col items-start gap-3 p-6">
        <p role={extrasStatus === "error" ? "alert" : "status"}>
          {extrasStatus === "error"
            ? t(
                "extensions:roster.loadFailed",
                "The saved participant list could not be loaded.",
              )
            : t(
                "extensions:roster.loadingSavedList",
                "Loading saved participants…",
              )}
        </p>
        {extrasStatus === "error" && (
          <Button type="button" onClick={retryExtras}>
            {t("extensions:roster.retryLoad", "Retry")}
          </Button>
        )}
      </div>
    )
  }

  const safeExtras: QuizExtrasV1 = (() => {
    if (!extras) {
      return {
        schemaVersion: 1,
        revision: 1,
        quizId: "temp-quiz",
        baseDigest: "0".repeat(64),
        questionIds: [],
        leaderboard: { mode: "upstream" },
        teams: { enabled: false, teams: [], autoAssign: "roundRobin" },
        audio: { cues: {} as never },
        perQuestion: {},
        roster: createDefaultRosterExtras(),
      }
    }

    if (isQuizExtrasV2(extras)) {
      return projectLegacyCompat(extras)
    }

    return extras
  })()

  const handleRosterChange = (updated: QuizExtrasV1) => {
    setExtras((prev: AnyQuizExtras | null) => {
      if (!prev) {
        return updated
      }

      if (isQuizExtrasV2(prev)) {
        return {
          ...prev,
          roster: updated.roster ?? createDefaultRosterExtras(),
        }
      }

      return {
        ...prev,
        roster: updated.roster,
      }
    })
  }

  const handleTeamsChange = (updated: QuizExtrasV1) => {
    setExtras((previous) =>
      previous ? { ...previous, teams: updated.teams } : previous,
    )
  }

  const tr = (key: string, fallback: string) =>
    t(`extensions:${key}`, { defaultValue: fallback })

  return (
    <div className="bg-muted flex min-w-0 flex-1 flex-col overflow-y-auto p-6 md:p-10">
      <div className="mx-auto flex w-full max-w-6xl flex-col gap-6">
        <div className="border-accent flex flex-col gap-1 border-b pb-4">
          <div className="flex items-center gap-3">
            <div className="bg-primary/10 text-primary rounded-lg p-2">
              <Users className="size-6" />
            </div>
            <div>
              <h1 className="text-foreground text-2xl font-bold tracking-tight">
                {t(
                  "extensions:studio.tabs.participants",
                  "Participants & Phone Roster",
                )}
              </h1>
            </div>
          </div>
        </div>

        <div className="border-accent bg-background rounded-xl border p-6 shadow-sm">
          <TeamsSection
            extras={safeExtras}
            onChange={handleTeamsChange}
            tr={tr}
          />
        </div>

        <div className="border-accent bg-background rounded-xl border p-6 shadow-sm">
          <p className="text-muted-foreground mb-4 text-sm">
            {t(
              "extensions:roster.saveWithGame",
              "Save the game to use this participant list in future rooms, including games assigned through Client Management.",
            )}
          </p>
          <RosterSection
            extras={safeExtras}
            onChange={handleRosterChange}
            tr={tr}
          />
        </div>
      </div>
    </div>
  )
}
