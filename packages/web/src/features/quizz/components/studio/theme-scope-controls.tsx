import { themeSlotForSceneKind } from "@razzia/extensions/presentation"
import { useState } from "react"
import { useTranslation } from "react-i18next"
import {
  createDefaultShowTheme,
  resolveShowTheme,
  savedThemeScope,
  updateScopedTheme,
  resetThemeSection,
  type ThemeOverrides,
  type ShowThemeAudioEvent,
  type ShowThemeSlotId,
  type ThemeInheritance,
  type CardBackgroundOverride,
  type ScopedThemeOverrides,
  showThemeText,
} from "@razzia/extensions/core"
import Button from "@razzia/web/components/Button"
import MediaLibrary from "@razzia/web/features/quizz/components/QuestionEditor/MediaLibrary"
import ConfigSection from "@razzia/web/features/quizz/components/QuestionEditor/QuestionEditorConfig/ConfigSection"
import { useQuizzEditor } from "@razzia/web/features/quizz/contexts/quizz-editor-context"
import { useActiveStudioTheme, useStudioEditor } from "./studio-editor-context"
import { ThemeAudioOptions } from "./theme-audio-options"
import { sceneSoundEvents } from "./sound-pack-editor-model"
import { StudioSelect } from "./studio-select"
import { BackgroundFillControls } from "./background-fill-controls"
import { BackgroundTreatmentControls } from "./background-treatment-controls"
import { useInstalledThemeCatalog } from "./installed-theme-catalog"

function omitKeys<T extends object>(value: T, keys: readonly string[]): T {
  return Object.fromEntries(
    Object.entries(value).filter(([key]) => !keys.includes(key)),
  ) as T
}
function legacyReset(
  section: "audio" | "background" | "motion",
  scene: boolean,
  reset: boolean,
) {
  if (!reset) {
    return {}
  }

  if (section === "background") {
    return { background: undefined }
  }

  if (section === "audio") {
    return scene ? { audio: undefined } : { audioCues: undefined }
  }

  if (scene) {
    return { stageAnimations: undefined }
  }

  return {
    stageAnimations: undefined,
    questionEntrance: undefined,
    questionDecoration: undefined,
  }
}

export function ThemeScopeControls({
  section,
  kind = "question",
}: {
  section: "audio" | "background" | "motion"
  kind?: "question" | "scene"
}) {
  const { t, i18n } = useTranslation()
  const registry = useInstalledThemeCatalog()
  const { selectedTimelineItem, scenes, updateSceneConfig } = useStudioEditor()
  const activeTheme = useActiveStudioTheme()
  const { extras, setExtras, currentQuestionId } = useQuizzEditor()
  const [picker, setPicker] = useState(false)
  const [archiveFull, setArchiveFull] = useState(false)
  const sceneId =
    kind === "scene" &&
    selectedTimelineItem &&
    selectedTimelineItem.kind !== "question"
      ? selectedTimelineItem.sceneId
      : undefined
  const questionCard = currentQuestionId
    ? extras?.perQuestion[currentQuestionId]
    : undefined
  const card = sceneId ? scenes[sceneId] : questionCard
  const selection = activeTheme ?? createDefaultShowTheme()
  const theme = resolveShowTheme({
    selection,
    scope: card?.themeOverrides,
    role: "manager",
    registry,
  })
  const compatible =
    card?.themeOverrides?.themeId === selection.id &&
    card.themeOverrides.themeVersion === selection.version
  const local = savedThemeScope(card?.themeOverrides, selection)
  const sceneKind = sceneId ? scenes[sceneId]?.kind : undefined
  const slot: ShowThemeSlotId = sceneKind
    ? themeSlotForSceneKind(sceneKind)
    : "question"
  const spec = theme.definition.slots[slot]
  const backgroundSlots: ShowThemeSlotId[] =
    kind === "question"
      ? ["question", "answerCards", "voting", "resultsReveal"]
      : [slot]
  const change = (
    overrides: ThemeOverrides,
    reset = false,
    background?: CardBackgroundOverride,
  ) => {
    let themeOverrides: ScopedThemeOverrides | null = null

    try {
      themeOverrides = updateScopedTheme(
        card?.themeOverrides,
        selection,
        overrides,
      )
    } catch {
      setArchiveFull(true)

      return
    }

    const cleared = {
      ...legacyReset(section, Boolean(sceneId), reset),
      ...(background ? { background } : {}),
    }

    if (sceneId) {
      updateSceneConfig(sceneId, { themeOverrides, ...cleared })

      return
    }

    if (!currentQuestionId) {
      return
    }

    setExtras((previous) =>
      previous
        ? {
            ...previous,
            perQuestion: {
              ...previous.perQuestion,
              [currentQuestionId]: {
                ...previous.perQuestion[currentQuestionId],
                ...cleared,
                themeOverrides,
              },
            },
          }
        : previous,
    )
  }
  const audioEvents: ShowThemeAudioEvent[] =
    kind === "question"
      ? [
          "showQuestion",
          "answersMusic",
          "revealResults",
          "answerSelected",
          "answerSubmitted",
          "timerWarning",
          "timerExpired",
          "voteLocked",
        ]
      : sceneSoundEvents(sceneKind)
  const reset = () => {
    const next = resetThemeSection(local, {
      section,
      slots: backgroundSlots,
      events: audioEvents,
    })
    change(next, true)
  }

  const hasOverride =
    section === "audio"
      ? audioEvents.some((event) => local.audio?.[event] !== undefined)
      : backgroundSlots.some((key) => local.slots?.[key] !== undefined)

  if (section === "audio" && audioEvents.length === 0) {
    return null
  }

  return (
    <ConfigSection title={t(`extensions:themes.sections.${section}`)}>
      <p className="text-muted-foreground text-xs">
        {t("extensions:themes.scopeDescription")}
      </p>
      {archiveFull && (
        <p role="alert" className="text-muted-foreground text-xs">
          {t("extensions:themes.archiveFull")}
        </p>
      )}
      {card?.themeOverrides && !compatible && (
        <p role="status" className="text-muted-foreground text-xs">
          {t("extensions:themes.invalidChoice")}
        </p>
      )}
      {section === "audio" ? (
        audioEvents.map((event) => (
          <ThemeAudioOptions
            key={event}
            theme={theme}
            event={event}
            value={local.audio?.[event]}
            onChange={(choice) => {
              const audio = { ...local.audio }

              if (choice) {
                audio[event] = choice
              } else {
                change({ ...local, audio: omitKeys(audio, [event]) })

                return
              }

              change({ ...local, audio })
            }}
          />
        ))
      ) : (
        <>
          {section === "background" && (
            <>
              <label className="text-xs font-medium">
                {t("extensions:themes.designInheritance.label")}
              </label>
              <StudioSelect
                value={local.slots?.[slot]?.inheritance ?? "__inherit"}
                ariaLabel={t("extensions:themes.designInheritance.label")}
                dataTestId="studio-card-inheritance"
                items={[
                  {
                    value: "__inherit",
                    label: t(
                      "extensions:themes.designInheritance.themeDefault",
                    ),
                  },
                  {
                    value: "inherited",
                    label: t("extensions:themes.designInheritance.inherited"),
                  },
                  {
                    value: "extended",
                    label: t("extensions:themes.designInheritance.extended"),
                  },
                  {
                    value: "independent",
                    label: t("extensions:themes.designInheritance.independent"),
                  },
                ]}
                onChange={(value) => {
                  const slots = { ...local.slots }
                  for (const key of backgroundSlots) {
                    const previous = { ...slots[key] }

                    if (value === "__inherit") {
                      delete previous.inheritance
                    } else {
                      previous.inheritance = value as ThemeInheritance
                    }

                    slots[key] = previous
                  }
                  change({ ...local, slots })
                }}
              />
              {theme.slots[slot].inheritance === "independent" && (
                <p className="text-muted-foreground text-xs">
                  {t("extensions:themes.designInheritance.independentHelp")}
                </p>
              )}
            </>
          )}
          {spec.variants.length > 1 && (
            <StudioSelect
              value={local.slots?.[slot]?.variantId ?? "__inherit"}
              items={[
                { value: "__inherit", label: t("extensions:themes.inherited") },
                ...spec.variants.map((variant) => ({
                  value: variant.id,
                  label: showThemeText(
                    theme.definition,
                    variant.labelKey,
                    i18n.language,
                    (key) => t(key),
                  ),
                })),
              ]}
              onChange={(variantId) =>
                change({
                  ...local,
                  slots: {
                    ...local.slots,
                    [slot]: {
                      ...omitKeys(local.slots?.[slot] ?? {}, ["variantId"]),
                      ...(variantId !== "__inherit" ? { variantId } : {}),
                      ...(spec.variants.find((item) => item.id === variantId)
                        ?.inheritance
                        ? {
                            inheritance: spec.variants.find(
                              (item) => item.id === variantId,
                            )?.inheritance,
                          }
                        : {}),
                    },
                  },
                })
              }
            />
          )}
          <p className="text-muted-foreground text-xs">
            {section === "motion"
              ? t("extensions:themes.motionOwned")
              : t("extensions:themes.inherited")}
          </p>
          {section === "background" &&
            (spec.customMedia !== "none" ||
              theme.slots[slot].inheritance === "independent") && (
              <Button type="button" size="sm" onClick={() => setPicker(true)}>
                {t("extensions:themes.customMedia")}
              </Button>
            )}
          {section === "background" && (
            <BackgroundFillControls
              value={theme.slots[slot].fill}
              canReset={backgroundSlots.some(
                (key) => local.slots?.[key]?.fill !== undefined,
              )}
              onChange={(fill) => {
                const slots = { ...local.slots }
                for (const key of backgroundSlots) {
                  const next = { ...slots[key] }

                  if (fill) {
                    next.fill = fill
                    delete next.mediaUrl
                    next.inheritance =
                      next.inheritance === "independent"
                        ? "independent"
                        : "extended"
                  } else {
                    delete next.fill
                  }

                  slots[key] = next
                }
                change({ ...local, slots })
              }}
            />
          )}
          {section === "background" && (
            <BackgroundTreatmentControls
              value={theme.slots[slot].treatment}
              canReset={backgroundSlots.some(
                (key) => local.slots?.[key]?.treatment !== undefined,
              )}
              onChange={(treatment) => {
                const slots = { ...local.slots }
                for (const key of backgroundSlots) {
                  const next = { ...slots[key] }

                  if (treatment) {
                    next.treatment = treatment
                    next.inheritance =
                      next.inheritance === "independent"
                        ? "independent"
                        : "extended"
                  } else {
                    delete next.treatment
                  }

                  slots[key] = next
                }
                change({ ...local, slots })
              }}
            />
          )}
          {section === "background" && theme.slots[slot].mediaUrl && (
            <img
              className="h-20 w-full rounded-lg object-cover"
              src={theme.slots[slot].mediaUrl}
              alt=""
            />
          )}
        </>
      )}
      {hasOverride && (
        <Button
          type="button"
          size="sm"
          className="bg-accent text-accent-foreground"
          onClick={reset}
        >
          {t("extensions:themes.sectionReset")}
        </Button>
      )}
      <MediaLibrary
        open={picker}
        onOpenChange={setPicker}
        acceptType="image"
        onSelect={(item) => {
          // Slots that forbid inherited custom media retain that policy.
          // Independent cards can author their own validated card background.
          if (
            theme.slots[slot].inheritance === "independent" &&
            spec.customMedia === "none"
          ) {
            change(local, false, {
              ...card?.background,
              url: item.url,
              fill: undefined,
              fit: "cover",
              position: "center",
              overlayOpacity: 0,
            })
            setPicker(false)

            return
          }

          const slots = { ...local.slots }
          for (const key of backgroundSlots) {
            slots[key] = {
              ...slots[key],
              mediaUrl: item.url,
              fill: undefined,
              fit: "cover",
              inheritance:
                slots[key]?.inheritance === "independent"
                  ? "independent"
                  : "extended",
            }
          }
          change({ ...local, slots })
          setPicker(false)
        }}
      />
    </ConfigSection>
  )
}
