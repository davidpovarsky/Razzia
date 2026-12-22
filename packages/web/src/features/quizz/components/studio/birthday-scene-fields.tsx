import type {
  BirthdayPerson,
  BirthdayTransition,
  SceneConfig,
} from "@razzia/extensions/core"
import MediaLibrary from "../QuestionEditor/MediaLibrary"
import { useState } from "react"
import { useTranslation } from "react-i18next"
import { useActiveStudioTheme, useStudioEditor } from "./studio-editor-context"

function BirthdayPersonFields({
  person,
  onChange,
}: {
  person: BirthdayPerson
  onChange: (change: BirthdayPerson) => void
}) {
  const { t } = useTranslation()

  return (
    <>
      <label className="studio-simple-field">
        <span>
          {t("extensions:studio.scene.birthdayHonoree", "Birthday honoree")}
        </span>
        <input
          dir="auto"
          type="text"
          maxLength={120}
          value={person.honoree ?? ""}
          onChange={(event) =>
            onChange({ honoree: event.target.value || undefined })
          }
        />
      </label>
      <label className="studio-simple-field">
        <span>{t("extensions:studio.scene.birthdayAge", "Age")}</span>
        <input
          type="number"
          min={0}
          max={150}
          step={1}
          value={person.age ?? ""}
          onChange={(event) => {
            const { value, valueAsNumber } = event.currentTarget

            if (!value) {
              onChange({ age: undefined })
            } else if (
              Number.isInteger(valueAsNumber) &&
              valueAsNumber >= 0 &&
              valueAsNumber <= 150
            ) {
              onChange({ age: valueAsNumber })
            }
          }}
        />
      </label>
    </>
  )
}

export function BirthdaySceneFields({ scene }: { scene: SceneConfig }) {
  const theme = useActiveStudioTheme()
  const { updateSceneConfig } = useStudioEditor()
  const [mediaOpen, setMediaOpen] = useState(false)
  const { t } = useTranslation()

  if (
    (scene.kind !== "opening" && scene.kind !== "transition") ||
    (!scene.birthday && theme?.id !== "birthday-spotlight")
  ) {
    return null
  }

  if (scene.kind === "opening") {
    return (
      <BirthdayPersonFields
        person={scene.birthday ?? {}}
        onChange={(change) =>
          updateSceneConfig(scene.id, {
            birthday: { ...scene.birthday, ...change },
          })
        }
      />
    )
  }

  const birthday = scene.birthday
  const updateBirthday = (value: BirthdayTransition | undefined) => {
    updateSceneConfig(scene.id, { birthday: value })
  }

  return (
    <>
      <label className="studio-simple-field">
        <span>
          {t("extensions:studio.scene.birthdayScene", "Birthday screen")}
        </span>
        <select
          value={birthday?.kind ?? "standard"}
          onChange={(event) => {
            const { value } = event.target

            if (value === "round") {
              updateBirthday({ kind: "round", motion: "static" })
            } else if (value === "tribute") {
              updateBirthday({ kind: "tribute", enabled: false })
            } else {
              updateBirthday(undefined)
            }
          }}
        >
          <option value="standard">
            {t("extensions:studio.scene.birthdayStandard", "Standard")}
          </option>
          <option value="round">
            {t("extensions:studio.scene.birthdayRound", "Round introduction")}
          </option>
          <option value="tribute">
            {t("extensions:studio.scene.birthdayTribute", "Birthday tribute")}
          </option>
        </select>
      </label>
      {birthday?.kind === "round" && (
        <label className="studio-simple-field">
          <span>
            {t(
              "extensions:studio.scene.birthdayRoundMotion",
              "Round introduction style",
            )}
          </span>
          <select
            value={birthday.motion}
            onChange={(event) =>
              updateBirthday({
                ...birthday,
                motion: event.target.value as typeof birthday.motion,
              })
            }
          >
            <option value="none">
              {t("extensions:studio.scene.birthdayNone", "None")}
            </option>
            <option value="static">
              {t("extensions:studio.scene.birthdayStatic", "Static title card")}
            </option>
            <option value="memory-album">
              {t("extensions:studio.scene.birthdayMemoryAlbum", "Memory Album")}
            </option>
            <option value="through-the-years">
              {t(
                "extensions:studio.scene.birthdayThroughYears",
                "Through the Years",
              )}
            </option>
            <option value="personal-memories">
              {t(
                "extensions:studio.scene.birthdayPersonalMemories",
                "Personal Memories",
              )}
            </option>
            <option value="spotlight">
              {t(
                "extensions:studio.scene.birthdaySpotlight",
                "In the Spotlight",
              )}
            </option>
          </select>
        </label>
      )}
      {birthday?.kind === "tribute" && (
        <>
          <label className="studio-simple-checkbox">
            <input
              type="checkbox"
              checked={birthday.enabled}
              onChange={(event) =>
                updateBirthday({ ...birthday, enabled: event.target.checked })
              }
            />
            {t(
              "extensions:studio.scene.birthdayShowTribute",
              "Show birthday tribute",
            )}
          </label>
          <BirthdayPersonFields
            person={birthday}
            onChange={(change) => updateBirthday({ ...birthday, ...change })}
          />
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              className="ux-editor-secondary"
              onClick={() => setMediaOpen(true)}
            >
              {birthday.imageUrl
                ? t("extensions:visuals.replaceMedia")
                : t(
                    "extensions:studio.scene.birthdaySelectPhoto",
                    "Choose tribute photo",
                  )}
            </button>
            {birthday.imageUrl && (
              <>
                <img
                  src={birthday.imageUrl}
                  alt=""
                  className="size-12 rounded object-contain"
                />
                <button
                  type="button"
                  className="ux-editor-secondary"
                  onClick={() =>
                    updateBirthday({ ...birthday, imageUrl: undefined })
                  }
                >
                  {t("extensions:visuals.removeMedia")}
                </button>
              </>
            )}
          </div>
          <MediaLibrary
            open={mediaOpen}
            onOpenChange={setMediaOpen}
            acceptType="image"
            onSelect={(media) =>
              updateBirthday({ ...birthday, imageUrl: media.url })
            }
          />
        </>
      )}
    </>
  )
}
