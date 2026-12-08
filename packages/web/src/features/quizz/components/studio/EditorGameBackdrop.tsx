import {
  resolveShowTheme,
  resolveTadazzStageBackground,
} from "@razzia/extensions/core"
import { showViewportStyle } from "@razzia/extensions/presentation"
import { BackgroundTreatmentLayers } from "@razzia/extensions/presentation/background/BackgroundTreatmentLayers"
import { STATUS } from "@razzia/common/types/game/status"
import defaultBackground from "@razzia/web/assets/background.png"
import { getBranding } from "@razzia/web/branding"
import { useQuizzEditor } from "@razzia/web/features/quizz/contexts/quizz-editor-context"
import { useInstalledThemeCatalog } from "./installed-theme-catalog"
import { useActiveStudioTheme, useStudioEditor } from "./studio-editor-context"

/** Editor chrome stays Razzia; the surrounding stage follows current game/card. */
export function EditorGameBackdrop() {
  const { extras, currentQuestionId } = useQuizzEditor()
  const { defaults, selectedTimelineItem, scenes } = useStudioEditor()
  const activeTheme = useActiveStudioTheme()
  const registry = useInstalledThemeCatalog()
  const card = (() => {
    if (selectedTimelineItem?.kind === "question") {
      return extras?.perQuestion[currentQuestionId]
    }

    if (selectedTimelineItem) {
      return scenes[selectedTimelineItem.sceneId]
    }

    return undefined
  })()
  const theme = resolveShowTheme({
    selection: activeTheme,
    scope: card?.themeOverrides,
    role: "manager",
    registry,
  })
  const backdrop = resolveTadazzStageBackground({
    settings: defaults.tadazzBackground,
    cardBackground: card?.background,
    originalUrl: getBranding()?.background ?? defaultBackground,
    tadazzImageUrl: theme.definition.assets.find(
      (asset) => asset.id === theme.definition.adapterAssets.showBackdrop,
    )?.url,
    reducedMotion: true,
  })
  const themeStyle = showViewportStyle(theme, null, STATUS.SHOW_QUESTION)
  const useExplicit = backdrop.source !== "original" || !themeStyle
  const hasLayers = useExplicit && Boolean(backdrop.fill ?? backdrop.treatment)
  const imageBackground = backdrop.url
    ? `url(${JSON.stringify(backdrop.url)})`
    : undefined

  return (
    <div
      className="editor-game-backdrop"
      data-testid="editor-game-backdrop"
      data-editor-theme={theme.definition.id}
      data-background-source={useExplicit ? backdrop.source : "theme"}
      style={
        useExplicit
          ? {
              backgroundImage: hasLayers ? "none" : imageBackground,
              backgroundSize: backdrop.fit,
              backgroundPosition: backdrop.position,
              backgroundColor: theme.definition.tokens.background,
            }
          : themeStyle
      }
      aria-hidden="true"
    >
      {hasLayers && (
        <BackgroundTreatmentLayers
          url={backdrop.url}
          fill={backdrop.fill}
          fit={backdrop.fit}
          position={backdrop.position}
          overlayOpacity={backdrop.overlayOpacity}
          treatment={backdrop.treatment}
          foreground={theme.definition.tokens.foreground}
          reducedMotion
        />
      )}
      {useExplicit && !hasLayers && backdrop.overlayOpacity > 0 && (
        <div
          style={{
            position: "absolute",
            inset: 0,
            background: "black",
            opacity: backdrop.overlayOpacity,
          }}
        />
      )}
    </div>
  )
}
