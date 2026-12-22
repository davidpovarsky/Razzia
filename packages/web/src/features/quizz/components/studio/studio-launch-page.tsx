import Button from "@razzia/web/components/Button"
import Card from "@razzia/web/components/Card"
import { useQuizzEditor } from "@razzia/web/features/quizz/contexts/quizz-editor-context"
import { isUnconfiguredMediaScene } from "@razzia/extensions/core/optional-media-scene"
import { useNavigate } from "@tanstack/react-router"
import {
  AlertTriangle,
  CheckCircle2,
  ListOrdered,
  Play,
  Rocket,
  Users,
} from "lucide-react"
import { useFormContext } from "react-hook-form"
import { useTranslation } from "react-i18next"
import { useStudioEditor } from "./studio-editor-context"

export const StudioLaunchPage = () => {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const { quizzId, extras, isExtrasDirty, extrasStatus } = useQuizzEditor()
  const { timeline, scenes } = useStudioEditor()
  const {
    formState: { isDirty },
  } = useFormContext()

  const questionItems = timeline.filter((tlItem) => tlItem.kind === "question")
  const nonQuestionItems = timeline.filter(
    (tlItem) => tlItem.kind !== "question",
  )

  const mediaItems = nonQuestionItems.filter(
    (tlItem) => tlItem.kind === "media",
  )
  const missingMedia = mediaItems.some((m) => {
    const s = scenes[m.sceneId]

    // Indexed legacy snapshots may reference a missing scene.
    // oxlint-disable-next-line typescript/no-unnecessary-condition -- Guard untrusted persisted timeline references.
    return !s || s.kind !== "media"
  })
  // An untouched optional slide is skipped by the live show, not a broken file.
  const emptyMedia = mediaItems.some((m) =>
    isUnconfiguredMediaScene(scenes[m.sceneId]),
  )

  const hasQuestions = questionItems.length > 0
  const participantCount = extras?.roster
    ? extras.roster.participants.length
    : 0

  const hasUnsavedChanges = isDirty || isExtrasDirty
  const savedId =
    quizzId ??
    (extras && !["temp-quiz", "temp-new"].includes(extras.quizId)
      ? extras.quizId
      : null)
  const isNew = !savedId
  const isReadyToLaunch =
    !isNew &&
    hasQuestions &&
    !hasUnsavedChanges &&
    !missingMedia &&
    extrasStatus === "ready"

  const handleLaunch = () => {
    if (isReadyToLaunch && savedId) {
      void navigate({
        href: `/studio/prepare?quiz=${encodeURIComponent(savedId)}`,
      })
    }
  }

  return (
    <div className="bg-muted flex min-w-0 flex-1 flex-col overflow-y-auto p-6 md:p-10">
      <div className="mx-auto flex w-full max-w-4xl flex-col gap-6">
        <div className="border-accent flex items-center gap-3 border-b pb-4">
          <div className="bg-primary/10 text-primary rounded-lg p-2">
            <Rocket className="size-6" />
          </div>
          <div>
            <h1 className="text-foreground text-2xl font-bold tracking-tight">
              {t("Prepare show", { ns: "tadazzSite" })}
            </h1>
          </div>
        </div>

        {/* Readiness Warnings */}
        {extrasStatus !== "ready" && (
          <p role="status" className="text-muted-foreground text-sm">
            {extrasStatus === "error"
              ? t("extensions:errors.loadQuizFailed")
              : t("common:loading")}
          </p>
        )}
        {isNew && (
          <div className="flex items-center gap-3 rounded-lg border border-yellow-500/40 bg-yellow-500/10 p-4 text-sm font-semibold text-yellow-700">
            <AlertTriangle className="size-5 shrink-0" />
            <span>
              {t(
                "extensions:studio.launch.saveFirst",
                "Please save the quiz before launching a live session.",
              )}
            </span>
          </div>
        )}

        {hasUnsavedChanges && !isNew && (
          <div className="flex items-center gap-3 rounded-lg border border-yellow-500/40 bg-yellow-500/10 p-4 text-sm font-semibold text-yellow-700">
            <AlertTriangle className="size-5 shrink-0" />
            <span>
              {t(
                "extensions:studio.launch.unsavedWarning",
                "Unsaved changes detected. Please save the quiz before launching.",
              )}
            </span>
          </div>
        )}

        {!hasQuestions && (
          <div className="flex items-center gap-3 rounded-lg border border-red-500/40 bg-red-500/10 p-4 text-sm font-semibold text-red-600">
            <AlertTriangle className="size-5 shrink-0" />
            <span>{t("extensions:studio.launch.noQuestionsWarning")}</span>
          </div>
        )}

        {missingMedia && (
          <div className="flex items-center gap-3 rounded-lg border border-yellow-500/40 bg-yellow-500/10 p-4 text-sm font-semibold text-yellow-700">
            <AlertTriangle className="size-5 shrink-0" />
            <span>{t("Missing image or video", { ns: "tadazzSite" })}</span>
          </div>
        )}

        {emptyMedia && (
          <p role="status" className="text-muted-foreground text-sm">
            {t("extensions:studio.launch.missingMediaWarning")}
          </p>
        )}

        {/* Summary Grid */}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <Card className="flex items-center gap-4 p-5">
            <div className="bg-primary/10 text-primary rounded-full p-3">
              <ListOrdered className="size-6" />
            </div>
            <div>
              <p className="text-foreground text-2xl font-black">
                {timeline.length}
              </p>
              <p className="text-muted-foreground text-xs font-semibold">
                {t("extensions:studio.launch.totalCards", "Timeline Cards")}
              </p>
            </div>
          </Card>

          <Card className="flex items-center gap-4 p-5">
            <div className="bg-primary/10 text-primary rounded-full p-3">
              <Play className="size-6" />
            </div>
            <div>
              <p className="text-foreground text-2xl font-black">
                {questionItems.length}
              </p>
              <p className="text-muted-foreground text-xs font-semibold">
                {t(
                  "extensions:studio.launch.totalQuestions",
                  "Questions & Surveys",
                )}
              </p>
            </div>
          </Card>

          <Card className="flex items-center gap-4 p-5">
            <div className="bg-primary/10 text-primary rounded-full p-3">
              <Users className="size-6" />
            </div>
            <div>
              <p className="text-foreground text-2xl font-black">
                {participantCount}
              </p>
              <p className="text-muted-foreground text-xs font-semibold">
                {t(
                  "extensions:studio.launch.totalParticipants",
                  "Registered Participants",
                )}
              </p>
            </div>
          </Card>
        </div>

        {/* Launch Action Card */}
        <Card className="flex flex-col items-center justify-center gap-4 p-8 text-center">
          <div
            className={
              isReadyToLaunch
                ? "rounded-full bg-green-500/10 p-4 text-green-600"
                : "rounded-full bg-yellow-500/10 p-4 text-yellow-600"
            }
          >
            {isReadyToLaunch ? (
              <CheckCircle2 className="size-12" />
            ) : (
              <AlertTriangle className="size-12" />
            )}
          </div>
          <div>
            <h2 className="text-foreground text-xl font-bold">
              {isReadyToLaunch
                ? t("extensions:studio.launch.summary", "Ready to Start")
                : t(
                    "extensions:studio.launch.unsavedTitle",
                    "Unsaved Changes or Requirements Missing",
                  )}
            </h2>
            <p className="text-muted-foreground max-w-md text-sm">
              {isReadyToLaunch
                ? t(
                    "Check your game, screen and sound before opening the waiting room. Players can join there; the show starts only when you choose.",
                    { ns: "tadazzSite", keySeparator: false },
                  )
                : t(
                    "extensions:studio.launch.unsavedDesc",
                    "Please save your quiz to ensure the live show reflects your latest timeline and question content.",
                  )}
            </p>
          </div>

          <Button
            type="button"
            size="lg"
            data-testid="studio-launch-btn"
            disabled={!isReadyToLaunch}
            onClick={handleLaunch}
            className="bg-primary text-primary-foreground flex items-center gap-2 rounded-xl px-8 py-6 text-lg font-bold shadow-md hover:opacity-90 disabled:opacity-50"
          >
            <Rocket className="size-5" />
            {t("Prepare show", { ns: "tadazzSite" })}
          </Button>
        </Card>
      </div>
    </div>
  )
}
