import type { SceneConfig } from "@razzia/extensions/core"
import { useState } from "react"
import { useTranslation } from "react-i18next"
import MediaLibrary from "../QuestionEditor/MediaLibrary"
import { useStudioEditor } from "./studio-editor-context"

export function ThroughTheYearsSceneFields({ scene }: { scene: SceneConfig }) {
  const { t } = useTranslation()
  const { updateSceneConfig } = useStudioEditor()
  const [mediaOpen, setMediaOpen] = useState(false)

  if (scene.kind !== "transition" || scene.throughTheYears !== "tribute") {
    return null
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      <button
        type="button"
        className="ux-editor-secondary"
        onClick={() => setMediaOpen(true)}
      >
        {scene.throughTheYearsPhoto
          ? t("extensions:visuals.replaceMedia")
          : t(
              "extensions:studio.scene.birthdaySelectPhoto",
              "Choose tribute photo",
            )}
      </button>
      {scene.throughTheYearsPhoto && (
        <>
          <img
            src={scene.throughTheYearsPhoto}
            alt=""
            className="size-12 rounded object-contain"
          />
          <button
            type="button"
            className="ux-editor-secondary"
            onClick={() =>
              updateSceneConfig(scene.id, { throughTheYearsPhoto: undefined })
            }
          >
            {t("extensions:visuals.removeMedia")}
          </button>
        </>
      )}
      <MediaLibrary
        open={mediaOpen}
        onOpenChange={setMediaOpen}
        acceptType="image"
        onSelect={(media) =>
          updateSceneConfig(scene.id, { throughTheYearsPhoto: media.url })
        }
      />
    </div>
  )
}
