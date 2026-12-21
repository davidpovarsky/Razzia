// oxlint-disable typescript/no-unnecessary-condition -- Manifest localizations are sparse JSON maps at runtime.
import { Button, Select } from "../../platform-ui"
import { getNativeShowLibrary } from "../../core/show-library/native-library"
import {
  SHOW_THEME_AUDIO_EVENTS,
  SHOW_THEME_SLOTS,
  type ThemeOverrides,
} from "../../core/show-themes/selection"
import {
  ANSWER_ENTRANCE_LIBRARY,
  ANSWER_ENTRANCE_PRESETS,
  answerEntrancePresetSchema,
} from "../../core/answer-entrances"
import { getExtensionResources } from "../../locales"
import { createInstance } from "i18next"
import type { PreviewLocale } from "../../presentation/show-library-preview/i18n"
import {
  builderThemeDefinition,
  type BuilderDocument,
  type BuilderEdit,
} from "./document"
import type { BuilderTextKey } from "./strings"
import { NativeMediaPanel, type BuilderBrandMedia } from "./native-media-panel"

const labels = createInstance()
void labels.init({
  initAsync: false,
  fallbackLng: false,
  defaultNS: "extensions",
  resources: getExtensionResources(),
})

export function nativeBuilderText(locale: PreviewLocale, key: string) {
  const normalized = key.replace(/^extensions:/u, "")
  const lookup = normalized.startsWith("themes.")
    ? normalized
    : `themes.${normalized}`
  // Bundled manifests may carry their own flat localized names/variant labels.
  for (const family of getNativeShowLibrary().families) {
    const value =
      family.definition.localizations?.[locale]?.[key] ??
      family.definition.localizations?.[locale]?.[lookup]

    if (value) {
      return value
    }
  }

  return labels.t(lookup, { lng: locale })
}

/** Exact native variants and one existing audio owner; no additional audio clock. */
export function NativeLibraryPanel({
  document,
  locale,
  role,
  scopeId,
  edit,
  readOnly,
  text,
  brand,
}: {
  document: BuilderDocument
  locale: PreviewLocale
  role: "all" | "manager" | "player" | "spectator"
  scopeId?: string
  edit: (edit: BuilderEdit) => void
  readOnly: boolean
  text: (key: BuilderTextKey) => string
  brand?: BuilderBrandMedia
}) {
  const definition = builderThemeDefinition(document)

  if (!definition) {
    return <p>{text("unavailable")}</p>
  }

  const family = {
    ref: { id: definition.id, version: definition.version },
    definition,
    visualSlots: SHOW_THEME_SLOTS.map((slot) => ({
      slot,
      ...definition.slots[slot],
    })),
    audioEvents: SHOW_THEME_AUDIO_EVENTS.map((event) => ({
      event,
      ...definition.audioEvents[event],
    })),
  }
  const { audioEvents } = family
  const label = (key: string) =>
    definition.localizations?.[locale]?.[key] ??
    definition.localizations?.en[key] ??
    nativeBuilderText(locale, key)
  const local = document.content.scopes.find(
    (s) => s.scopeId === scopeId,
  )?.selection
  const localOverrides =
    local?.themeId === family.ref.id &&
    local.themeVersion === family.ref.version
      ? local.overrides
      : {}
  const overrides = scopeId
    ? localOverrides
    : document.content.selection.overrides
  const section = role === "all" ? overrides : (overrides.roles?.[role] ?? {})
  const change = (
    next: Pick<ThemeOverrides, "slots" | "audio" | "answerEntrance">,
  ) =>
    edit({
      type: "native-overrides",
      ...(scopeId ? { scopeId } : {}),
      value:
        role === "all"
          ? { ...overrides, ...next }
          : {
              ...overrides,
              roles: { ...overrides.roles, [role]: { ...section, ...next } },
            },
    })

  return (
    <details open data-testid="native-theme-library">
      <summary>
        {text("screens")} · 15 / {text("audio")} · 16
      </summary>
      <fieldset className="theme-builder-native-group">
        <legend>{text("screens")}</legend>
        <div className="theme-builder-native-grid">
          {family.visualSlots.map((slot) => (
            <Select
              key={slot.slot}
              label={nativeBuilderText(locale, `slots.${slot.slot}`)}
              value={section.slots?.[slot.slot]?.variantId ?? "inherit"}
              disabled={readOnly}
              onChange={(event) => {
                const slots = { ...section.slots }

                if (event.target.value === "inherit") {
                  Reflect.deleteProperty(slots, slot.slot)
                } else {
                  slots[slot.slot] = {
                    variantId: event.target.value,
                  }
                }

                change({ slots })
              }}
            >
              <option value="inherit">{text("inherited")}</option>
              {slot.variants.map((variant) => (
                <option key={variant.id} value={variant.id}>
                  {label(variant.labelKey)}
                </option>
              ))}
            </Select>
          ))}
        </div>
      </fieldset>
      <NativeMediaPanel
        brand={brand}
        family={family}
        section={section}
        change={change}
        readOnly={readOnly}
        text={text}
        label={label}
      />
      <fieldset className="theme-builder-native-group">
        <legend>{text("audio")}</legend>
        <div className="theme-builder-native-grid">
          {audioEvents.map((audio) => (
            <Select
              key={audio.event}
              label={nativeBuilderText(locale, `audio.${audio.event}`)}
              value={
                section.audio?.[audio.event]?.muted
                  ? "mute"
                  : (section.audio?.[audio.event]?.variantId ?? "inherit")
              }
              disabled={readOnly}
              onChange={(event) => {
                const choices = { ...section.audio }

                if (event.target.value === "inherit") {
                  Reflect.deleteProperty(choices, audio.event)
                } else {
                  choices[audio.event] =
                    event.target.value === "mute"
                      ? { muted: true }
                      : { variantId: event.target.value, muted: false }
                }

                change({ audio: choices })
              }}
            >
              <option value="inherit">{text("inherited")}</option>
              <option value="mute">{text("mute")}</option>
              {audio.variants.map((variant) => (
                <option key={variant.id} value={variant.id}>
                  {label(variant.labelKey)}
                </option>
              ))}
            </Select>
          ))}
        </div>
      </fieldset>
      <Select
        label={locale === "he" ? "כניסת תשובות" : "Answer entrance"}
        value={section.answerEntrance ?? "inherit"}
        disabled={readOnly}
        onChange={(event) =>
          change({
            answerEntrance:
              event.target.value === "inherit"
                ? undefined
                : answerEntrancePresetSchema.parse(event.target.value),
          })
        }
      >
        <option value="inherit">{text("inherited")}</option>
        <option value="native">
          {locale === "he" ? "אנימציה מקורית" : "Original motion"}
        </option>
        {ANSWER_ENTRANCE_PRESETS.map((preset) => (
          <option key={preset} value={preset}>
            {locale === "he"
              ? ANSWER_ENTRANCE_LIBRARY[preset].heName
              : ANSWER_ENTRANCE_LIBRARY[preset].name}
          </option>
        ))}
      </Select>
      <Button
        disabled={readOnly}
        onClick={() =>
          change({ slots: {}, audio: {}, answerEntrance: undefined })
        }
      >
        {text("reset")}
      </Button>
    </details>
  )
}
