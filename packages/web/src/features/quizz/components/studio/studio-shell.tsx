import {
  PlatformThemeProvider,
  usePlatformContext,
} from "@razzia/extensions/platform-ui"
import Button from "@razzia/web/components/Button"
import Loader from "@razzia/web/components/Loader"
import { useQuizzEditor } from "@razzia/web/features/quizz/contexts/quizz-editor-context"
import { useTranslation } from "react-i18next"
import { useFormContext } from "react-hook-form"
import QuestionEditor from "@razzia/web/features/quizz/components/QuestionEditor"
import QuizzEditorHeader from "@razzia/web/features/quizz/components/QuizzEditorHeader"
import { StudioEditorProvider, useStudioEditor } from "./studio-editor-context"
import { StudioLaunchPage } from "./studio-launch-page"
import { StudioParticipantsPage } from "./studio-participants-page"
import { StudioSceneEditor } from "./studio-scene-editor"
import { StudioSettingsPage } from "./studio-settings-page"
import { InstalledThemeCatalogProvider } from "./installed-theme-catalog"
import { EditorReadonlyPreview } from "@razzia/extensions/presentation"
import { ShowThemeSettings } from "./show-theme-settings"
import "./studio-next.css"
import { StudioNextUiProvider, StudioNextReviewNotice } from "./studio-next-ui"
import { StudioNextCatalogue } from "./studio-next-catalogue"
import { StudioHelpProvider } from "./studio-help"
import { StudioSupportNavigation } from "./studio-support-navigation"
import { StudioPersistentWorkspace } from "./studio-persistent-workspace"

const StudioContent = () => {
  const { activeTab, selectedTimelineItem, setActiveTab } = useStudioEditor()
  const { extrasStatus, retryExtras } = useQuizzEditor()
  const { t } = useTranslation()
  const { getValues } =
    useFormContext<
      import("@razzia/web/features/quizz/contexts/quizz-editor-context").QuizzFormValues
    >()

  if (extrasStatus !== "ready") {
    return (
      <div
        data-testid="studio-load-state"
        role="status"
        className="flex flex-1 flex-col items-center justify-center gap-4 p-8 text-center"
      >
        {extrasStatus === "loading" ? (
          <Loader className="text-primary size-10" />
        ) : null}
        <p>
          {t(
            extrasStatus === "loading"
              ? "common:loading"
              : "extensions:errors.loadQuizFailed",
          )}
        </p>
        {extrasStatus === "error" && (
          <Button type="button" onClick={retryExtras}>
            {t("extensions:conflict.reload")}
          </Button>
        )}
      </div>
    )
  }

  if (activeTab === "design") {
    return (
      <div
        className="studio-next-page min-h-0 flex-1 overflow-auto p-4"
        data-studio-help="design-page"
      >
        <ShowThemeSettings />
      </div>
    )
  }

  if (activeTab === "preview") {
    return (
      <div className="min-h-0 flex-1 overflow-auto p-4">
        <EditorReadonlyPreview
          subject={getValues("subject")}
          readQuizz={getValues}
          initiallyOpen
          onClose={() => setActiveTab("questions")}
        />
      </div>
    )
  }

  if (activeTab === "participants") {
    return (
      <div
        className="studio-next-page min-h-0 flex-1 overflow-auto"
        data-studio-help="participants-page"
      >
        <StudioParticipantsPage />
      </div>
    )
  }

  if (activeTab === "settings") {
    return (
      <div
        className="studio-next-page min-h-0 flex-1 overflow-auto"
        data-studio-help="settings-page"
      >
        <StudioSettingsPage />
      </div>
    )
  }

  if (activeTab === "launch") {
    return (
      <div className="studio-next-page min-h-0 flex-1 overflow-auto">
        <StudioLaunchPage />
      </div>
    )
  }

  const renderSelectedEditor = () => {
    if (selectedTimelineItem?.kind === "question") {
      return <QuestionEditor />
    }

    return selectedTimelineItem ? <StudioSceneEditor /> : null
  }

  return (
    <StudioPersistentWorkspace>
      {renderSelectedEditor()}
    </StudioPersistentWorkspace>
  )
}

export const StudioShell = () => {
  const { t, i18n } = useTranslation()
  const platformContext = usePlatformContext()
  const {
    formState: { isSubmitting },
  } = useFormContext()

  return (
    <PlatformThemeProvider
      context={platformContext}
      appearance="light"
      dir={i18n.dir()}
    >
      <InstalledThemeCatalogProvider>
        <StudioEditorProvider>
          <StudioNextUiProvider>
            <StudioHelpProvider>
              <div
                dir={i18n.dir()}
                data-studio-help-root
                className="native-editor-shell studio-next relative flex max-w-full flex-col"
              >
                <StudioNextReviewNotice />
                <QuizzEditorHeader />
                {isSubmitting && (
                  <p role="status" className="sr-only">
                    {t("common:loading")}
                  </p>
                )}
                <div
                  id="studio-content"
                  aria-busy={isSubmitting}
                  className="flex min-h-0 min-w-0 flex-1 flex-col"
                >
                  <StudioContent />
                </div>
                <StudioNextCatalogue />
                <StudioSupportNavigation />
              </div>
            </StudioHelpProvider>
          </StudioNextUiProvider>
        </StudioEditorProvider>
      </InstalledThemeCatalogProvider>
    </PlatformThemeProvider>
  )
}
