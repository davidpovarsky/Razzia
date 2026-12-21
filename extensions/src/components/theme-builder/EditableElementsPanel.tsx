import { useEffect, useState } from "react"
import { Button, Input, Select } from "../../platform-ui"
import { siteRequest } from "../../site/adapters/client"
import { showThemeRegistry } from "../../core/show-themes/registry"
import {
  SHOW_THEME_ROLES,
  SHOW_THEME_SLOTS,
  THEME_ELEMENT_EFFECTS,
  themeElementEffectLabel,
  customThemeEffectSchema,
  themeEditableElementSchema,
  type CustomThemeEffect,
  type ThemeEditableElement,
} from "../../core/show-themes/selection"
import {
  defaultEditableElements,
  resolveEditableElementPolicy,
} from "../../core/show-themes/definition"
import type { BuilderDocument, BuilderEdit } from "./document"
import type { PreviewLocale } from "../../presentation/show-library-preview/i18n"

type Property = ThemeEditableElement["properties"][number]
const decorationProperties: Property[] = [
  "imageUrl",
  "effect",
  "effectDurationMs",
  "hidden",
  "rotation",
  "width",
  "opacity",
  "offsetX",
  "offsetY",
  "backgroundColor",
  "borderRadius",
]
const propertyNames: Record<Property, [string, string]> = {
  imageUrl: ["החלפת תמונה", "Replace image"],
  effect: ["בחירת אפקט", "Choose effect"],
  effectDurationMs: ["משך האפקט", "Effect duration"],
  hidden: ["הסתרה והצגה", "Visibility"],
  rotation: ["סיבוב", "Rotation"],
  width: ["גודל", "Size"],
  opacity: ["שקיפות", "Opacity"],
  offsetX: ["מיקום אופקי", "Horizontal position"],
  offsetY: ["מיקום אנכי", "Vertical position"],
  color: ["צבע", "Text color"],
  backgroundColor: ["צבע משטח", "Surface color"],
  fontSize: ["גודל גופן", "Font size"],
  fontWeight: ["משקל גופן", "Font weight"],
  textAlign: ["יישור", "Alignment"],
  borderRadius: ["עיגול פינות", "Corner radius"],
}
const defaultProperties: Property[] = [
  "imageUrl",
  "effect",
  "effectDurationMs",
  "hidden",
  "rotation",
  "width",
  "opacity",
  "offsetX",
  "offsetY",
]
const ownImage = /^\/media\/[a-zA-Z0-9_-]+\.(?:png|jpe?g|webp|gif|avif)$/iu
type Placement = NonNullable<ThemeEditableElement["placement"]>
type ImageChoice = { url: string; name: string; type: string }

function NumberField({
  label,
  value,
  min,
  max,
  step = 1,
  disabled,
  onCommit,
}: {
  label: string
  value: number
  min: number
  max: number
  step?: number
  disabled: boolean
  onCommit: (value: number) => void
}) {
  // Validate only on commit so typing a negative or multi-digit number is possible.
  const [draft, setDraft] = useState(String(value))
  useEffect(() => setDraft(String(value)), [value])
  const commit = () => {
    const next = Number(draft)

    if (draft.trim() && Number.isFinite(next) && next >= min && next <= max) {
      onCommit(next)
    } else {
      setDraft(String(value))
    }
  }

  return (
    <Input
      type="number"
      label={label}
      value={draft}
      min={min}
      max={max}
      step={step}
      disabled={disabled}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key === "Enter") {
          e.currentTarget.blur()
        }
      }}
    />
  )
}

/** Versioned authoring controls, using the same policy/schema consumed by Studio and live stages. */
export function EditableElementsPanel({
  document,
  locale,
  readOnly,
  edit,
}: {
  document: BuilderDocument
  locale: PreviewLocale
  readOnly: boolean
  edit: (value: BuilderEdit) => void
}) {
  const he = locale === "he",
    say = (h: string, e: string) => (he ? h : e)
  const base = showThemeRegistry.get(
    document.content.selection.id,
    document.content.selection.version,
  )
  const elements =
    document.content.editableElements ??
    (base ? defaultEditableElements(base) : [])
  const [selected, setSelected] = useState("")
  const [effectId, setEffectId] = useState("")
  const [error, setError] = useState(false)
  const [images, setImages] = useState<ImageChoice[]>([])
  useEffect(() => {
    const controller = new AbortController()

    if (!readOnly) {
      void siteRequest<{ media: ImageChoice[] }>("/api/media", {
        signal: controller.signal,
      })
        .then((result) => {
          if (!controller.signal.aborted && Array.isArray(result.media)) {
            setImages(
              result.media
                .filter(
                  (item) =>
                    item.type === "image" &&
                    typeof item.url === "string" &&
                    ownImage.test(item.url) &&
                    typeof item.name === "string",
                )
                .slice(0, 2048),
            )
          }
        })
        .catch(() => undefined)
    }

    return () => controller.abort()
  }, [document.id, readOnly])

  if (
    !base ||
    ![
      "tadazz-classic-stage",
      "tadazz-original-stage",
      "razzia-native-stage",
    ].includes(base.rendererId)
  ) {
    return null
  }

  const current = elements.find((item) => item.id === selected) ?? elements[0]
  const builtin = base.assets.filter((item) => item.kind === "image")
  const label = (item: { label: { en: string; he?: string } }) =>
    (he && item.label.he) || item.label.en
  const effectLabel = (id: string) => themeElementEffectLabel(id, he, current)
  const apply = (next: readonly ThemeEditableElement[]) => {
    if (readOnly) {
      return false
    }

    try {
      const policy = resolveEditableElementPolicy(base, next)
      edit({ type: "editable-elements", value: policy })
      setError(false)

      return true
    } catch {
      setError(true)

      return false
    }
  }
  const update = (patch: Partial<ThemeEditableElement>) => {
    if (current) {
      apply(
        elements.map((item) =>
          item.id === current.id ? { ...item, ...patch } : item,
        ),
      )
    }
  }
  const add = () => {
    if (!builtin.length || elements.length >= 64 || readOnly) {
      return
    }

    const id = "theme:decoration-" + crypto.randomUUID()

    if (
      apply([
        ...elements,
        themeEditableElementSchema.parse({
          id,
          label: { en: "New decoration", he: "איור חדש" },
          properties: defaultProperties,
          effects: [...THEME_ELEMENT_EFFECTS],
          placement: {
            assetId: builtin[0].id,
            slots: ["interlude"],
            roles: ["manager", "spectator"],
            x: 75,
            y: 8,
            width: 20,
            height: 25,
          },
        }),
      ])
    ) {
      setSelected(id)
    }
  }
  const native = defaultEditableElements(base).find(
    (item) => item.id === current?.id,
  )
  const possible: Property[] =
    native && !native.placement
      ? [
          ...new Set([
            ...native.properties,
            ...(native.properties.includes("effect")
              ? ["effectDurationMs" as const]
              : []),
          ]),
        ]
      : decorationProperties
  const custom =
    current?.customEffects?.find((item) => item.id === effectId) ??
    current?.customEffects?.[0]
  const toggleProperty = (property: Property, checked: boolean) => {
    if (!current) {
      return
    }

    const next = new Set(current.properties)

    if (checked) {
      next.add(property)
    } else {
      next.delete(property)
    }

    if (property === "effect" && !checked) {
      next.delete("effectDurationMs")
    }

    if (property === "effectDurationMs" && checked) {
      next.add("effect")
    }

    if (!next.size) {
      update({ locked: true })

      return
    }

    update({
      properties: [...next],
      effects: next.has("effect")
        ? (current.effects ?? [...THEME_ELEMENT_EFFECTS])
        : undefined,
    })
  }
  const toggleEffect = (id: string, checked: boolean) => {
    if (!current) {
      return
    }

    const options = new Set(current.effects ?? [])

    if (checked) {
      options.add(id)
    } else {
      options.delete(id)
    }

    if (!options.size) {
      options.add("none")
    }

    update({ effects: [...options] })
  }
  const updateCustom = (patch: Partial<CustomThemeEffect>) => {
    if (current && custom) {
      update({
        customEffects: current.customEffects?.map((item) =>
          item.id === custom.id ? { ...item, ...patch } : item,
        ),
      })
    }
  }
  const addCustom = () => {
    if (!current || (current.customEffects?.length ?? 0) >= 16) {
      return
    }

    const id = "custom-" + crypto.randomUUID()
    const effect = customThemeEffectSchema.parse({
      id,
      label: { en: "Custom effect", he: "אפקט אישי" },
      durationMs: 900,
      easing: "ease-out",
      loop: false,
      from: { opacity: 0, scale: 0.7, x: 0, y: 12, rotation: 0 },
      to: {},
    })

    if (
      apply(
        elements.map((item) =>
          item.id === current.id
            ? {
                ...item,
                customEffects: [...(item.customEffects ?? []), effect],
                properties: [
                  ...new Set([...item.properties, "effect" as const]),
                ],
                effects: [...(item.effects ?? ["none"]), id],
              }
            : item,
        ),
      )
    ) {
      setEffectId(id)
    }
  }
  const removeCustom = () => {
    if (!current || !custom) {
      return
    }

    const effects = (current.effects ?? []).filter((id) => id !== custom.id)
    update({
      customEffects: current.customEffects?.filter(
        (item) => item.id !== custom.id,
      ),
      effects: current.properties.includes("effect")
        ? effects.length
          ? effects
          : ["none"]
        : undefined,
      defaultEffect:
        current.defaultEffect === custom.id ? undefined : current.defaultEffect,
    })
    setEffectId("")
  }
  const updatePlacement = (patch: Partial<Placement>) => {
    if (current?.placement) {
      update({ placement: { ...current.placement, ...patch } })
    }
  }
  const propertyLabel = (property: Property) =>
    propertyNames[property][he ? 0 : 1]

  return (
    <section
      className="theme-builder-properties"
      data-testid="builder-editable-elements"
      dir={he ? "rtl" : "ltr"}
    >
      <h2>{say("רכיבים דינמיים בערכה", "Editable theme elements")}</h2>
      <p>
        {say(
          "בחרו מה מותר לשנות בעורך המשחק. הגדרות אלו נשמרות בגרסת הערכה.",
          "Choose which properties players' game editor may change. These settings are saved in the theme version.",
        )}
      </p>
      <Select
        label={say("רכיב", "Element")}
        value={current?.id ?? ""}
        onChange={(e) => {
          setSelected(e.target.value)
          setEffectId("")
        }}
      >
        {!current && (
          <option value="">{say("אין רכיבים", "No elements")}</option>
        )}
        {elements.map((item) => (
          <option key={item.id} value={item.id}>
            {label(item)}
            {item.locked ? say(" (נעול)", " (locked)") : ""}
          </option>
        ))}
      </Select>
      <Button
        disabled={readOnly || !builtin.length || elements.length >= 64}
        onClick={add}
      >
        {say("הוספת רכיב גרפי", "Add graphic element")}
      </Button>
      {current && (
        <>
          <Input
            label={say("שם באנגלית", "English label")}
            value={current.label.en}
            maxLength={120}
            disabled={readOnly}
            onChange={(e) => {
              if (e.target.value.trim()) {
                update({ label: { ...current.label, en: e.target.value } })
              }
            }}
          />
          <Input
            label={say("שם בעברית", "Hebrew label")}
            value={current.label.he ?? ""}
            maxLength={120}
            disabled={readOnly}
            onChange={(e) =>
              update({
                label: { ...current.label, he: e.target.value || undefined },
              })
            }
          />
          <label>
            <input
              type="checkbox"
              checked={!current.locked}
              disabled={readOnly}
              onChange={(e) => update({ locked: !e.target.checked })}
            />{" "}
            {say(
              "אפשר למשתמש לערוך רכיב זה",
              "Allow game editor to edit this element",
            )}
          </label>
          {!current.locked && (
            <fieldset className="theme-builder-native-group">
              <legend>
                {say("מאפיינים פתוחים לעריכה", "Editable properties")}
              </legend>
              {possible.map((property) => (
                <label key={property} style={{ display: "block" }}>
                  <input
                    type="checkbox"
                    checked={current.properties.includes(property)}
                    disabled={readOnly}
                    onChange={(e) => toggleProperty(property, e.target.checked)}
                  />{" "}
                  {propertyLabel(property)}
                </label>
              ))}
            </fieldset>
          )}
          {current.placement && (
            <>
              <Select
                label={say("תמונת ברירת מחדל", "Default image")}
                disabled={readOnly}
                value={
                  current.placement.assetId
                    ? "asset:" + current.placement.assetId
                    : current.placement.imageUrl
                }
                onChange={(e) =>
                  updatePlacement(
                    e.target.value.startsWith("asset:")
                      ? {
                          assetId: e.target.value.slice(6),
                          imageUrl: undefined,
                        }
                      : { imageUrl: e.target.value, assetId: undefined },
                  )
                }
              >
                {builtin.map((item) => (
                  <option key={item.id} value={"asset:" + item.id}>
                    {item.id}
                  </option>
                ))}
                {current.placement.imageUrl &&
                  !images.some(
                    (item) => item.url === current.placement?.imageUrl,
                  ) && (
                    <option value={current.placement.imageUrl}>
                      {current.placement.imageUrl}
                    </option>
                  )}
                {images.map((item) => (
                  <option key={item.url} value={item.url}>
                    {item.name}
                  </option>
                ))}
              </Select>
              <img
                alt=""
                src={
                  current.placement.imageUrl ??
                  builtin.find((item) => item.id === current.placement?.assetId)
                    ?.url
                }
                style={{
                  maxWidth: "100%",
                  maxHeight: 120,
                  objectFit: "contain",
                }}
              />
              <fieldset className="theme-builder-native-group">
                <legend>{say("מסכים", "Screens")}</legend>
                {SHOW_THEME_SLOTS.map((slot) => (
                  <label key={slot} style={{ display: "block" }}>
                    <input
                      type="checkbox"
                      checked={current.placement?.slots.includes(slot)}
                      disabled={readOnly}
                      onChange={(e) => {
                        const old = current.placement!.slots
                        const next = e.target.checked
                          ? [...old, slot]
                          : old.filter((item) => item !== slot)

                        if (next.length) {
                          updatePlacement({ slots: next })
                        }
                      }}
                    />{" "}
                    {slot}
                  </label>
                ))}
              </fieldset>
              <fieldset className="theme-builder-native-group">
                <legend>{say("תפקידים", "Roles")}</legend>
                {SHOW_THEME_ROLES.map((role) => (
                  <label key={role} style={{ display: "block" }}>
                    <input
                      type="checkbox"
                      checked={(
                        current.placement?.roles ?? SHOW_THEME_ROLES
                      ).includes(role)}
                      disabled={readOnly}
                      onChange={(e) => {
                        const old = current.placement?.roles ?? [
                          ...SHOW_THEME_ROLES,
                        ]
                        const next = e.target.checked
                          ? [...old, role]
                          : old.filter((item) => item !== role)

                        if (next.length) {
                          updatePlacement({ roles: next })
                        }
                      }}
                    />{" "}
                    {role}
                  </label>
                ))}
              </fieldset>
              {(["x", "y", "width", "height"] as const).map((key) => (
                <NumberField
                  key={current.id + key}
                  label={key + " (%)"}
                  value={current.placement![key]}
                  min={key === "x" || key === "y" ? 0 : 1}
                  max={100}
                  disabled={readOnly}
                  onCommit={(value) => updatePlacement({ [key]: value })}
                />
              ))}
              <Button
                variant="destructive"
                disabled={readOnly}
                onClick={() => {
                  if (
                    apply(elements.filter((item) => item.id !== current.id))
                  ) {
                    setSelected("")
                  }
                }}
              >
                {say("הסרת רכיב", "Remove decoration")}
              </Button>
            </>
          )}
          {!current.locked && current.properties.includes("effect") && (
            <fieldset className="theme-builder-native-group">
              <legend>{say("אפקטים מותרים", "Available effects")}</legend>
              <Button
                disabled={readOnly}
                onClick={() =>
                  update({
                    effects: [
                      ...THEME_ELEMENT_EFFECTS,
                      ...(current.customEffects ?? []).map((item) => item.id),
                    ],
                  })
                }
              >
                {say("בחר את כל האפקטים", "Enable all effects")}
              </Button>
              {[
                ...THEME_ELEMENT_EFFECTS,
                ...(current.customEffects ?? []).map((item) => item.id),
              ].map((id) => (
                <label key={id} style={{ display: "block" }}>
                  <input
                    type="checkbox"
                    checked={current.effects?.includes(id)}
                    disabled={readOnly}
                    onChange={(e) => toggleEffect(id, e.target.checked)}
                  />{" "}
                  {effectLabel(id)}
                </label>
              ))}
            </fieldset>
          )}
          {possible.includes("effect") && (
            <>
              <Select
                label={say("אפקט ברירת מחדל", "Default effect")}
                value={current.defaultEffect ?? ""}
                disabled={readOnly}
                onChange={(e) =>
                  update({ defaultEffect: e.target.value || undefined })
                }
              >
                <option value="">
                  {say("מקורי מהערכה", "Original theme effect")}
                </option>
                {[
                  ...THEME_ELEMENT_EFFECTS,
                  ...(current.customEffects ?? []).map((item) => item.id),
                ].map((id) => (
                  <option key={id} value={id}>
                    {effectLabel(id)}
                  </option>
                ))}
              </Select>
              <NumberField
                label={say("משך ברירת מחדל (ms)", "Default duration (ms)")}
                value={
                  current.defaultEffectDurationMs ??
                  current.customEffects?.find(
                    (item) => item.id === current.defaultEffect,
                  )?.durationMs ??
                  900
                }
                min={250}
                max={10000}
                disabled={readOnly || !current.defaultEffect}
                onCommit={(value) => update({ defaultEffectDurationMs: value })}
              />
              <Button
                disabled={
                  readOnly || (current.customEffects?.length ?? 0) >= 16
                }
                onClick={addCustom}
              >
                {say("יצירת אפקט ייחודי", "Create custom effect")}
              </Button>
              {custom && (
                <>
                  <Select
                    label={say("עריכת אפקט ייחודי", "Edit custom effect")}
                    value={custom.id}
                    onChange={(e) => setEffectId(e.target.value)}
                  >
                    {current.customEffects?.map((item) => (
                      <option key={item.id} value={item.id}>
                        {label(item)}
                      </option>
                    ))}
                  </Select>
                  <Input
                    label={say("שם אפקט באנגלית", "Effect English label")}
                    value={custom.label.en}
                    maxLength={100}
                    disabled={readOnly}
                    onChange={(e) => {
                      if (e.target.value.trim()) {
                        updateCustom({
                          label: { ...custom.label, en: e.target.value },
                        })
                      }
                    }}
                  />
                  <Input
                    label={say("שם אפקט בעברית", "Effect Hebrew label")}
                    value={custom.label.he ?? ""}
                    maxLength={100}
                    disabled={readOnly}
                    onChange={(e) =>
                      updateCustom({
                        label: {
                          ...custom.label,
                          he: e.target.value || undefined,
                        },
                      })
                    }
                  />
                  <NumberField
                    key={custom.id + "duration"}
                    label={say("משך (ms)", "Duration (ms)")}
                    value={custom.durationMs}
                    min={250}
                    max={10000}
                    disabled={readOnly}
                    onCommit={(value) => updateCustom({ durationMs: value })}
                  />
                  <Select
                    label={say("קצב", "Easing")}
                    value={custom.easing}
                    disabled={readOnly}
                    onChange={(e) =>
                      updateCustom({
                        easing: e.target.value as CustomThemeEffect["easing"],
                      })
                    }
                  >
                    {["linear", "ease-in", "ease-out", "ease-in-out"].map(
                      (value) => (
                        <option key={value}>{value}</option>
                      ),
                    )}
                  </Select>
                  <label>
                    <input
                      type="checkbox"
                      checked={custom.loop}
                      disabled={readOnly}
                      onChange={(e) => updateCustom({ loop: e.target.checked })}
                    />{" "}
                    {say("חזרה מחזורית", "Loop")}
                  </label>
                  {(["from", "to"] as const).map((frame) => (
                    <fieldset
                      key={frame}
                      className="theme-builder-native-group"
                    >
                      <legend>
                        {frame === "from"
                          ? say("מצב התחלתי", "Start frame")
                          : say("מצב סופי", "End frame")}
                      </legend>
                      {(
                        ["opacity", "scale", "rotation", "x", "y"] as const
                      ).map((key) => (
                        <NumberField
                          key={custom.id + frame + key}
                          label={frame + " " + key}
                          value={custom[frame][key]}
                          min={
                            key === "opacity"
                              ? 0
                              : key === "scale"
                                ? 0.2
                                : key === "rotation"
                                  ? -180
                                  : -100
                          }
                          max={
                            key === "opacity"
                              ? 1
                              : key === "scale"
                                ? 2
                                : key === "rotation"
                                  ? 180
                                  : 100
                          }
                          step={key === "opacity" || key === "scale" ? 0.05 : 1}
                          disabled={readOnly}
                          onCommit={(value) =>
                            updateCustom({
                              [frame]: { ...custom[frame], [key]: value },
                            })
                          }
                        />
                      ))}
                    </fieldset>
                  ))}
                  <Button
                    disabled={readOnly}
                    onClick={() =>
                      update({
                        defaultEffect: custom.id,
                        defaultEffectDurationMs: undefined,
                      })
                    }
                  >
                    {say(
                      "השתמש כברירת מחדל בתצוגה",
                      "Use as preview/default effect",
                    )}
                  </Button>
                  <Button
                    variant="destructive"
                    disabled={readOnly}
                    onClick={removeCustom}
                  >
                    {say("הסרת אפקט", "Remove effect")}
                  </Button>
                </>
              )}
            </>
          )}
          {error && (
            <p role="alert">
              {say(
                "הערך אינו נתמך או חורג מגבולות הבמה.",
                "Unsupported value or outside stage bounds.",
              )}
            </p>
          )}
        </>
      )}
    </section>
  )
}
