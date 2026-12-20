import type { SceneConfig } from "@razzia/extensions/core"
import { useState } from "react"
import { useTranslation } from "react-i18next"
import MediaLibrary from "../QuestionEditor/MediaLibrary"
import { useStudioEditor } from "./studio-editor-context"

export function PerfectPairSceneFields({ scene }: { scene: SceneConfig }) {
  const { t } = useTranslation()
  const { updateSceneConfig } = useStudioEditor()
  const [mediaOpen, setMediaOpen] = useState(false)
  if (scene.kind !== "transition" || !scene.perfectPair) {
    return null
  }
  const settings = scene.perfectPair

  if (settings.kind === "round") {
    return (
      <label className="studio-simple-field">
        <span>
          {t(
            "extensions:studio.scene.perfectPairRoundMotion",
            "Round animation",
          )}
        </span>
        <select
          value={settings.motion}
          onChange={({ target: { value } }) => {
            if (value === "album" || value === "static" || value === "none") {
              updateSceneConfig(scene.id, {
                perfectPair: { kind: "round", motion: value },
              })
            }
          }}
        >
          <option value="album">
            {t("extensions:studio.scene.birthdayMemoryAlbum", "Memory album")}
          </option>
          <option value="static">
            {t("extensions:studio.scene.birthdayStatic", "Static title card")}
          </option>
          <option value="none">
            {t("extensions:studio.scene.birthdayNone", "None")}
          </option>
        </select>
      </label>
    )
  }

  return (
    <>
      <label className="studio-simple-checkbox">
        <input
          type="checkbox"
          checked={settings.enabled}
          onChange={({ target }) =>
            updateSceneConfig(scene.id, {
              perfectPair: { ...settings, enabled: target.checked },
            })
          }
        />
        {t("extensions:studio.scene.perfectPairShowTribute", "Show Mazal Tov")}
      </label>
      {settings.enabled && (
        <label className="studio-simple-field">
          <span>
            {t("extensions:studio.scene.perfectPairNames", "Couple's names")}
          </span>
          <input
            dir="auto"
            maxLength={120}
            value={settings.names ?? ""}
            onChange={({ target }) =>
              updateSceneConfig(scene.id, {
                perfectPair: { ...settings, names: target.value || undefined },
              })
            }
          />
        </label>
      )}
      {settings.enabled && (
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            className="ux-editor-secondary"
            onClick={() => setMediaOpen(true)}
          >
            {settings.imageUrl
              ? t("extensions:visuals.replaceMedia")
              : t(
                  "extensions:studio.scene.birthdaySelectPhoto",
                  "Choose tribute photo",
                )}
          </button>
          {settings.imageUrl && (
            <>
              <img
                src={settings.imageUrl}
                alt=""
                className="size-12 rounded object-contain"
              />
              <button
                type="button"
                className="ux-editor-secondary"
                onClick={() =>
                  updateSceneConfig(scene.id, {
                    perfectPair: { ...settings, imageUrl: undefined },
                  })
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
              updateSceneConfig(scene.id, {
                perfectPair: { ...settings, imageUrl: media.url },
              })
            }
          />
        </div>
      )}
    </>
  )
}
