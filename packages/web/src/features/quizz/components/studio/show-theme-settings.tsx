import { lazy, Suspense, useState } from "react"
import { ChevronDown, Palette, SlidersHorizontal, Volume2 } from "lucide-react"
import { useTranslation } from "react-i18next"
import {
  ANSWER_ENTRANCE_PRESETS,
  ANSWER_ENTRANCE_LIBRARY,
  answerEntrancePresetSchema,
  SHOW_THEME_AUDIO_EVENTS,
  SHOW_THEME_SLOTS,
  createDefaultShowTheme,
  isLegacyShowRollback,
  resetThemeScope,
  resolveShowTheme,
  planGameThemeChange,
  isQuizExtrasV2,
  showThemeText,
  type ShowThemeSelection,
  type ThemeOverrides,
  type ThemeInheritance,
  type ApplicationCompositionPin,
} from "@razzia/extensions/core"
import Button from "@razzia/web/components/Button"
import Card from "@razzia/web/components/Card"
import AlertDialog from "@razzia/web/components/AlertDialog"
import MediaLibrary from "@razzia/web/features/quizz/components/QuestionEditor/MediaLibrary"
import ConfigField from "@razzia/web/features/quizz/components/QuestionEditor/QuestionEditorConfig/ConfigField"
import { useStudioEditor } from "./studio-editor-context"
import { StudioSelect } from "./studio-select"
import { showThemeFamilyChoices } from "./show-theme-choices"
import { themeCatalogText } from "./theme-catalog-copy"
import {
  readThemeCatalogRequest,
  offeredThemeCatalogRequest,
  withoutThemeCatalogRequest,
} from "./theme-catalog-request"
import { BackgroundFillControls } from "./background-fill-controls"
import { BackgroundTreatmentControls } from "./background-treatment-controls"
import { ThemeAudioOptions } from "./theme-audio-options"
import { ShowThemePreview } from "./show-theme-preview"
import { PublishedCompositionSelect } from "@razzia/extensions/presentation"
import {
  useInstalledThemeCatalog,
  useAvailableShowThemes,
  useThemeCatalogStatus,
} from "./installed-theme-catalog"

const customerDescriptions: Record<string, string> = {
  "tadazz-classic":
    "The ultimate gameshow experience. Perfect for any occasion.",
  "family-mixup":
    "A warm, playful design for family celebrations and personal quizzes.",
  "royal-quiz": "An elegant gameshow for special occasions and formal events.",
  "neon-arcade":
    "A colourful, high-energy design for parties, youth events and fast-paced challenges.",
  "magic-storybook":
    "An enchanting illustrated design for children and imaginative quizzes.",
  "sports-arena":
    "Bring out everyone's competitive spirit with an energetic stadium-style gameshow.",
  "mystery-noir":
    "A suspenseful, detective-inspired design for mysteries and challenges.",
  "bms-memory-files":
    "A fun, school-inspired design for class quizzes, reunions and educational events.",
}

const ThemePackageImporter = lazy(() =>
  import("@razzia/web/features/manager/components/packages/PackageManager").then(
    (module) => ({ default: module.PackageManager }),
  ),
)

export function ShowThemeSettings({ compact = false }: { compact?: boolean }) {
  const { t, i18n } = useTranslation()
  const {
    defaults,
    updateDefaults,
    setActiveTab,
    captureStudioSnapshot,
    editStudioContent,
  } = useStudioEditor()
  const registry = useInstalledThemeCatalog()
  const available = useAvailableShowThemes()
  const catalog = useThemeCatalogStatus()
  const [catalogRequest, setCatalogRequest] = useState(() =>
    typeof window === "undefined"
      ? null
      : readThemeCatalogRequest(window.location.search),
  )
  const [confirmCatalog, setConfirmCatalog] = useState(false)
  const [catalogResult, setCatalogResult] = useState<
    "applied" | "failed" | null
  >(null)
  const offeredRequest = offeredThemeCatalogRequest(catalogRequest, available)
  const requestedDefinition = offeredRequest
    ? registry.get(offeredRequest.id, offeredRequest.version)
    : undefined
  const requestedName = requestedDefinition
    ? showThemeText(
        requestedDefinition,
        requestedDefinition.nameKey,
        i18n.language,
        t,
      )
    : ""
  const clearCatalogRequest = () => {
    if (catalogRequest) {
      window.history.replaceState(
        window.history.state,
        "",
        withoutThemeCatalogRequest(window.location.href),
      )
      setCatalogRequest(null)
    }

    setConfirmCatalog(false)
  }
  const [importing, setImporting] = useState(false)
  const [importStarted, setImportStarted] = useState(false)
  const [imported, setImported] = useState(false)
  const [pending, setPending] = useState<ShowThemeSelection | null>(null)
  const [showPreview, setShowPreview] = useState(false)
  const [pickingSlot, setPickingSlot] = useState<
    (typeof SHOW_THEME_SLOTS)[number] | null
  >(null)
  const [archiveFull, setArchiveFull] = useState(false)
  const [versionChoices, setVersionChoices] = useState<{
    selectedPin: string
    versions: Record<string, string>
  } | null>(null)
  const selected = defaults.showTheme ?? createDefaultShowTheme()
  const theme = resolveShowTheme({
    selection: selected,
    role: "manager",
    registry,
  })
  const selectedPin = `${selected.id}@${selected.version}`
  const choices = showThemeFamilyChoices({
    registry,
    available,
    selected,
    history: defaults.themeHistory,
  })
  const update = (overrides: ThemeOverrides) =>
    updateDefaults({ showTheme: { ...selected, overrides } })
  const choose = (
    next: ShowThemeSelection,
    composition?: ApplicationCompositionPin,
    stayOnThemes = false,
  ) => {
    const snapshot = captureStudioSnapshot()

    if (!snapshot || !isQuizExtrasV2(snapshot.extras)) {
      return false
    }

    const plan = planGameThemeChange({
      defaults: snapshot.extras.defaults,
      items: snapshot.extras.timeline,
      posterUrl: snapshot.extras.authoring?.posterUrl,
      next,
      registry,
      composition,
    })

    if (!plan) {
      setArchiveFull(true)

      return false
    }

    editStudioContent((draft) => {
      if (!isQuizExtrasV2(draft.extras)) {
        return
      }

      draft.extras.defaults = { ...draft.extras.defaults, ...plan.defaults }
      draft.extras.authoring = {
        ...draft.extras.authoring,
        posterUrl: plan.posterUrl,
      }
    })
    setArchiveFull(false)
    setPending(null)
    setVersionChoices(null)
    clearCatalogRequest()

    if (!stayOnThemes) {
      setActiveTab("questions")
    }

    return true
  }

  return (
    <div className="w-full" data-testid="show-theme-settings">
      <Card
        className={
          compact
            ? "flex w-full max-w-none flex-col gap-4 rounded-none border-0 p-3 shadow-none"
            : "flex w-full max-w-none flex-col gap-5 p-6 md:p-8"
        }
      >
        {!compact && (
          <h2 className="text-foreground text-lg font-bold">
            {t("extensions:themes.title")}
          </h2>
        )}
        <p className="text-muted-foreground text-sm">
          {t(
            "extensions:themes.chooseDescription",
            "Change this game's appearance without changing its questions or players. Save the game to keep your selection.",
          )}
        </p>
        {catalogRequest && (
          <section
            className="border-accent bg-accent/30 flex flex-col gap-3 rounded-xl border p-4"
            data-testid="theme-catalog-request"
            aria-label={themeCatalogText(i18n.language, "useTheme")}
          >
            {requestedDefinition ? (
              <>
                <h3 className="text-foreground font-semibold">
                  {themeCatalogText(i18n.language, "useTitle", {
                    name: requestedName,
                  })}
                </h3>
                <p className="text-muted-foreground text-sm">
                  {themeCatalogText(i18n.language, "pendingDescription", {
                    name: requestedName,
                  })}
                </p>
                <p className="text-muted-foreground text-xs">
                  {t("extensions:themes.version")}:{" "}
                  <bdi>{requestedDefinition.version}</bdi>
                </p>
                <div className="flex flex-wrap gap-2">
                  <Button
                    type="button"
                    className="ux-editor-primary min-h-11"
                    onClick={() => {
                      setCatalogResult(null)
                      setConfirmCatalog(true)
                    }}
                  >
                    {themeCatalogText(i18n.language, "useTheme")}
                  </Button>
                  <Button
                    type="button"
                    className="ux-editor-secondary min-h-11"
                    onClick={clearCatalogRequest}
                  >
                    {t("common:cancel")}
                  </Button>
                </div>
              </>
            ) : (
              <>
                <p role="alert">
                  {themeCatalogText(i18n.language, "selectionUnavailable")}
                </p>
                <Button type="button" size="sm" onClick={clearCatalogRequest}>
                  {t("common:cancel")}
                </Button>
              </>
            )}
          </section>
        )}
        {catalogResult && (
          <p
            role={catalogResult === "applied" ? "status" : "alert"}
            className="text-foreground text-sm"
            data-testid="theme-catalog-result"
          >
            {themeCatalogText(
              i18n.language,
              catalogResult === "applied" ? "applied" : "applyFailed",
            )}
          </p>
        )}
        {catalog.failed && (
          <div role="alert" className="flex flex-col gap-2 text-sm">
            <p>
              {t(
                "extensions:themes.catalogUnavailable",
                "Installed themes could not be loaded. Your saved theme has not been changed.",
              )}
            </p>
            <Button type="button" size="sm" onClick={catalog.retry}>
              {t("extensions:conflict.reload")}
            </Button>
          </div>
        )}
        <details className="ux-advanced-options">
          <summary>
            <SlidersHorizontal size={16} aria-hidden="true" />
            {t("Advanced options", { ns: "tadazzSite" })}
          </summary>
          <div className="ux-advanced-content">
            <Button
              type="button"
              size="sm"
              className="bg-accent text-accent-foreground min-h-11"
              onClick={() => {
                setImportStarted(true)
                setImporting((value) => !value)
              }}
              aria-expanded={importing}
              data-testid="editor-import-theme-toggle"
            >
              {t("extensions:themes.importTheme", "Import theme")}
            </Button>
            {importStarted && (
              <div hidden={!importing}>
                <Suspense fallback={<p role="status">{t("common:loading")}</p>}>
                  <ThemePackageImporter
                    file={null}
                    themesOnly
                    onFileConsumed={() => undefined}
                    onImported={() => setImported(true)}
                  />
                </Suspense>
              </div>
            )}
            {imported && (
              <p role="status" className="text-muted-foreground text-sm">
                {t(
                  "extensions:themes.imported",
                  "Theme installed. Choose it below, then save your game.",
                )}
              </p>
            )}
            <PublishedCompositionSelect
              hideWhenEmpty={compact}
              pin={defaults.showComposition}
              onSelect={(value) => {
                if (!value) {
                  choose(selected)
                } else {
                  choose(value.selection, value.pin)
                }
              }}
            />
          </div>
        </details>
        {theme.diagnostics.length > 0 && (
          <p role="status" className="text-muted-foreground text-sm">
            {t("extensions:themes.unknownTheme")}
          </p>
        )}
        {archiveFull && (
          <p role="alert" className="text-muted-foreground text-sm">
            {t("extensions:themes.archiveFull")}
          </p>
        )}
        <div className={compact ? "flex flex-col gap-3" : "ux-theme-grid"}>
          {choices.map((family) => {
            const requestedVersion =
              versionChoices?.selectedPin === selectedPin
                ? versionChoices.versions[family.id]
                : undefined
            const choice =
              family.versions.find(
                (value) => value.definition.version === requestedVersion,
              ) ?? family.preferred
            const { definition } = choice
            const name =
              definition.id === "bms-memory-files"
                ? t("School Files", { ns: "tadazzSite" })
                : showThemeText(
                    definition,
                    definition.nameKey,
                    i18n.language,
                    (key) => t(key),
                  )
            const poster = definition.assets.find(
              (asset) => asset.id === definition.posterAssetId,
            )
            const active =
              !isLegacyShowRollback(defaults) &&
              selected.id === definition.id &&
              selected.version === definition.version

            return (
              <div
                key={family.id}
                className={
                  compact
                    ? "border-accent grid grid-cols-[5rem_minmax(0,1fr)] items-center gap-3 rounded-xl border p-3"
                    : "border-accent flex flex-col items-stretch gap-3 rounded-xl border p-4"
                }
                data-testid={`show-theme-${definition.id}`}
                data-theme-version={definition.version}
              >
                <img
                  src={poster?.url}
                  alt=""
                  className={
                    compact
                      ? "aspect-video w-20 rounded-lg object-cover"
                      : "aspect-video w-full shrink-0 rounded-lg object-cover"
                  }
                  loading="lazy"
                />
                <div
                  className={
                    compact
                      ? "flex min-w-0 flex-col gap-1"
                      : "flex min-w-0 flex-1 flex-col gap-1 sm:min-w-40"
                  }
                >
                  <p className="text-foreground font-semibold">{name}</p>
                  <p className="text-muted-foreground text-xs">
                    {customerDescriptions[definition.id]
                      ? t(customerDescriptions[definition.id], {
                          ns: "tadazzSite",
                        })
                      : showThemeText(
                          definition,
                          definition.descriptionKey,
                          i18n.language,
                          (key) => t(key),
                        )}
                  </p>
                  {family.versions.length > 1 ? (
                    <div className="flex flex-col gap-1">
                      <span className="text-muted-foreground text-xs">
                        {t("extensions:themes.version")}
                      </span>
                      <StudioSelect
                        value={definition.version}
                        ariaLabel={`${name}: ${t("extensions:themes.version")}`}
                        dataTestId={`theme-version-${family.id}`}
                        items={family.versions.map((value) => ({
                          value: value.definition.version,
                          label: value.definition.version,
                        }))}
                        onChange={(version) =>
                          setVersionChoices((previous) => ({
                            selectedPin,
                            versions: {
                              ...(previous?.selectedPin === selectedPin
                                ? previous.versions
                                : {}),
                              [family.id]: version,
                            },
                          }))
                        }
                      />
                    </div>
                  ) : (
                    <p className="text-muted-foreground text-xs">
                      {t("extensions:themes.version")}: {definition.version}
                    </p>
                  )}
                  {definition.id === "story-builder" && (
                    <p className="text-muted-foreground text-xs">
                      {t(
                        "For audience voting and storytelling, start with the ready-made Story Builder game. This design keeps your existing questions.",
                        { ns: "tadazzSite" },
                      )}
                    </p>
                  )}
                </div>
                <Button
                  type="button"
                  size="sm"
                  disabled={active}
                  className={
                    active
                      ? "ux-editor-secondary min-h-11"
                      : "ux-editor-primary min-h-11"
                  }
                  onClick={() => {
                    const next = structuredClone(choice.selection)

                    if (
                      defaults.showTheme &&
                      (Object.keys(selected.overrides).length > 0 ||
                        selected.id !== next.id)
                    ) {
                      setPending(next)
                    } else {
                      choose(next)
                    }
                  }}
                >
                  {active
                    ? t("extensions:themes.active")
                    : t("extensions:themes.select")}
                </Button>
              </div>
            )
          })}
        </div>
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            size="sm"
            className={compact ? "min-h-11" : undefined}
            onClick={() => setShowPreview((value) => !value)}
          >
            {t("extensions:themes.preview")}
          </Button>
          <Button
            type="button"
            size="sm"
            className="bg-accent text-accent-foreground min-h-11"
            onClick={() =>
              updateDefaults({ showTheme: resetThemeScope(selected) })
            }
          >
            {t("extensions:themes.reset")}
          </Button>
        </div>
        {showPreview && <ShowThemePreview />}
        <>
          <ConfigField>
            <ConfigField.Label
              label={i18n.dir() === "rtl" ? "כניסת תשובות" : "Answer entrance"}
            />
            <StudioSelect
              dataTestId="studio-theme-answer-entrance"
              ariaLabel={
                i18n.dir() === "rtl" ? "כניסת תשובות" : "Answer entrance"
              }
              value={selected.overrides.answerEntrance ?? "__inherit"}
              items={[
                { value: "__inherit", label: t("extensions:themes.default") },
                {
                  value: "native",
                  label:
                    i18n.dir() === "rtl" ? "אנימציה מקורית" : "Original motion",
                },
                ...ANSWER_ENTRANCE_PRESETS.map((preset) => ({
                  value: preset,
                  label:
                    i18n.dir() === "rtl"
                      ? ANSWER_ENTRANCE_LIBRARY[preset].heName
                      : ANSWER_ENTRANCE_LIBRARY[preset].name,
                })),
              ]}
              onChange={(value) => {
                const next = { ...selected.overrides }

                if (value === "__inherit") {
                  delete next.answerEntrance
                } else {
                  next.answerEntrance = answerEntrancePresetSchema.parse(value)
                }

                update(next)
              }}
            />
            {theme.answerEntrance && theme.answerEntrance !== "native" && (
              <ConfigField.Description>
                {i18n.dir() === "rtl"
                  ? ANSWER_ENTRANCE_LIBRARY[theme.answerEntrance].heDescription
                  : ANSWER_ENTRANCE_LIBRARY[theme.answerEntrance].description}
              </ConfigField.Description>
            )}
          </ConfigField>
        </>
        {!isLegacyShowRollback(defaults) && (
          <>
            <details className="group border-accent rounded-lg border p-3">
              <summary className="text-foreground flex cursor-pointer list-none items-center gap-2 text-sm font-semibold [&::-webkit-details-marker]:hidden">
                <Palette className="size-4 shrink-0" aria-hidden="true" />
                {t("extensions:themes.sections.visuals")}
                <ChevronDown
                  className="ms-auto size-4 shrink-0 transition-transform group-open:rotate-180"
                  aria-hidden="true"
                />
              </summary>
              <div className="mt-4 grid gap-4 sm:grid-cols-2">
                {SHOW_THEME_SLOTS.map((slot) => {
                  const spec = theme.definition.slots[slot]
                  const local = selected.overrides.slots?.[slot]

                  return (
                    <ConfigField key={slot}>
                      <ConfigField.Label
                        label={t(`extensions:themes.slots.${slot}`)}
                      />
                      <StudioSelect
                        value={local?.inheritance ?? "__inherit"}
                        ariaLabel={
                          i18n.dir() === "rtl"
                            ? "ירושת עיצוב"
                            : "Design inheritance"
                        }
                        dataTestId={`studio-theme-inheritance-${slot}`}
                        items={[
                          {
                            value: "__inherit",
                            label:
                              i18n.dir() === "rtl"
                                ? "ברירת המחדל של הערכה"
                                : "Theme default",
                          },
                          {
                            value: "inherited",
                            label:
                              i18n.dir() === "rtl" ? "ירושה מלאה" : "Inherited",
                          },
                          {
                            value: "extended",
                            label:
                              i18n.dir() === "rtl"
                                ? "ירושה עם הרחבות"
                                : "Extended",
                          },
                          {
                            value: "independent",
                            label:
                              i18n.dir() === "rtl"
                                ? "עיצוב עצמאי"
                                : "Independent",
                          },
                        ]}
                        onChange={(value) => {
                          const next = { ...local }

                          if (value === "__inherit") {
                            delete next.inheritance
                          } else {
                            next.inheritance = value as ThemeInheritance
                          }

                          update({
                            ...selected.overrides,
                            slots: {
                              ...selected.overrides.slots,
                              [slot]: next,
                            },
                          })
                        }}
                      />
                      {spec.variants.length > 1 ? (
                        <StudioSelect
                          value={local?.variantId ?? "__inherit"}
                          items={[
                            {
                              value: "__inherit",
                              label: t("extensions:themes.default"),
                            },
                            ...spec.variants.map((item) => ({
                              value: item.id,
                              label: showThemeText(
                                theme.definition,
                                item.labelKey,
                                i18n.language,
                                (key) => t(key),
                              ),
                            })),
                          ]}
                          onChange={(variantId) =>
                            update({
                              ...selected.overrides,
                              slots: {
                                ...selected.overrides.slots,
                                [slot]: {
                                  ...Object.fromEntries(
                                    Object.entries(local ?? {}).filter(
                                      ([key]) => key !== "variantId",
                                    ),
                                  ),
                                  ...(variantId !== "__inherit"
                                    ? { variantId }
                                    : {}),
                                  ...(spec.variants.find(
                                    (item) => item.id === variantId,
                                  )?.inheritance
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
                      ) : (
                        <p className="text-muted-foreground text-xs">
                          {t("extensions:themes.default")}
                        </p>
                      )}
                      {spec.customMedia !== "none" && (
                        <Button
                          type="button"
                          size="sm"
                          onClick={() => setPickingSlot(slot)}
                        >
                          {t("extensions:themes.customMedia")}
                        </Button>
                      )}
                      <BackgroundFillControls
                        value={theme.slots[slot].fill}
                        canReset={local?.fill !== undefined}
                        onChange={(fill) => {
                          const next = { ...local }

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

                          update({
                            ...selected.overrides,
                            slots: {
                              ...selected.overrides.slots,
                              [slot]: next,
                            },
                          })
                        }}
                      />
                      <BackgroundTreatmentControls
                        value={theme.slots[slot].treatment}
                        canReset={local?.treatment !== undefined}
                        onChange={(treatment) => {
                          const next = { ...local }

                          if (treatment) {
                            next.treatment = treatment
                            next.inheritance =
                              next.inheritance === "independent"
                                ? "independent"
                                : "extended"
                          } else {
                            delete next.treatment
                          }

                          update({
                            ...selected.overrides,
                            slots: {
                              ...selected.overrides.slots,
                              [slot]: next,
                            },
                          })
                        }}
                      />
                      {local?.mediaUrl && (
                        <p className="text-muted-foreground truncate text-xs">
                          {local.mediaUrl.split("/").at(-1)}
                        </p>
                      )}
                    </ConfigField>
                  )
                })}
              </div>
            </details>
            <details className="group border-accent rounded-lg border p-3">
              <summary className="text-foreground flex cursor-pointer list-none items-center gap-2 text-sm font-semibold [&::-webkit-details-marker]:hidden">
                <Volume2 className="size-4 shrink-0" aria-hidden="true" />
                {t("extensions:themes.sections.audio")}
                <ChevronDown
                  className="ms-auto size-4 shrink-0 transition-transform group-open:rotate-180"
                  aria-hidden="true"
                />
              </summary>
              <div className="mt-4 grid gap-4 sm:grid-cols-2">
                {SHOW_THEME_AUDIO_EVENTS.map((event) => (
                  <ThemeAudioOptions
                    key={event}
                    theme={theme}
                    event={event}
                    value={selected.overrides.audio?.[event]}
                    onChange={(choice) => {
                      const audio = { ...selected.overrides.audio }

                      if (choice) {
                        audio[event] = choice
                      } else {
                        update({
                          ...selected.overrides,
                          audio: Object.fromEntries(
                            Object.entries(audio).filter(
                              ([key]) => key !== event,
                            ),
                          ),
                        })

                        return
                      }

                      update({ ...selected.overrides, audio })
                    }}
                  />
                ))}
              </div>
            </details>
          </>
        )}
        <MediaLibrary
          open={pickingSlot !== null}
          onOpenChange={(open) => {
            if (!open) {
              setPickingSlot(null)
            }
          }}
          acceptType="image"
          onSelect={(item) => {
            if (pickingSlot) {
              update({
                ...selected.overrides,
                slots: {
                  ...selected.overrides.slots,
                  [pickingSlot]: {
                    ...selected.overrides.slots?.[pickingSlot],
                    mediaUrl: item.url,
                    fill: undefined,
                    fit: "cover",
                    inheritance:
                      selected.overrides.slots?.[pickingSlot]?.inheritance ===
                      "independent"
                        ? "independent"
                        : "extended",
                  },
                },
              })
            }

            setPickingSlot(null)
          }}
        />
        <AlertDialog
          open={confirmCatalog}
          onOpenChange={setConfirmCatalog}
          title={t("extensions:themes.switchTitle")}
          description={t("extensions:themes.switchDescription")}
          confirmLabel={themeCatalogText(i18n.language, "useTheme")}
          confirmTestId="theme-catalog-confirm"
          onConfirm={() => {
            // Re-admit the exact offer at the confirmation boundary.
            const next = offeredThemeCatalogRequest(catalogRequest, available)

            if (!next) {
              setCatalogResult("failed")

              return
            }

            try {
              setCatalogResult(
                choose(next, undefined, true) ? "applied" : "failed",
              )
            } catch {
              setCatalogResult("failed")
            }
          }}
        />
        <AlertDialog
          open={pending !== null}
          onOpenChange={(open) => {
            if (!open) {
              setPending(null)
            }
          }}
          title={t("extensions:themes.switchTitle")}
          description={t("extensions:themes.switchDescription")}
          confirmLabel={t("extensions:themes.select")}
          onConfirm={() => {
            if (pending) {
              choose(pending)
            }
          }}
        />
      </Card>
    </div>
  )
}
