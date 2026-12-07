import type { ShowThemeSlotId } from "../../core/show-themes/selection"
import { useOptionalShowTheme, useThemeEditableElement } from "./context"

function Decoration({ id }: { id: string }) {
  const theme = useOptionalShowTheme()
  const { declaration, style, attributes } = useThemeEditableElement(id)
  const placement = declaration?.placement

  if (!placement || !theme) {
    return null
  }

  const url =
    style?.imageUrl ??
    placement.imageUrl ??
    theme.definition.assets.find((asset) => asset.id === placement.assetId)?.url

  if (!url) {
    return null
  }

  return (
    <div
      {...attributes}
      aria-hidden="true"
      style={{
        position: "absolute",
        left: `${placement.x}%`,
        top: `${placement.y}%`,
        width: `${placement.width}%`,
        height: `${placement.height}%`,
        pointerEvents: (attributes as Record<string, unknown>)[
          "data-studio-element"
        ]
          ? "auto"
          : "none",
      }}
    >
      <img
        src={url}
        alt=""
        draggable={false}
        style={{ width: "100%", height: "100%", objectFit: "contain" }}
      />
    </div>
  )
}

/** Theme-defined decorations use the same DOM selection contract as native elements. */
export function EditableThemeDecorations({ slot }: { slot: ShowThemeSlotId }) {
  const theme = useOptionalShowTheme()

  if (!theme) {
    return null
  }

  return (
    <>
      {(theme.editableElements ?? theme.definition.editableElements)
        ?.filter(
          (element) =>
            element.placement?.slots.includes(slot) &&
            (!element.placement.roles ||
              element.placement.roles.includes(theme.role)),
        )
        .map((element) => (
          <Decoration key={element.id} id={element.id} />
        ))}
    </>
  )
}
