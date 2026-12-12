import type { ResolvedShowTheme } from "./resolve"

/** Only an explicitly admitted transition illustration selects the native art screen. */
export function usesAuthoredNativeInterim(
  theme: ResolvedShowTheme | undefined,
  sceneKind: string | undefined,
): boolean {
  if (
    sceneKind !== "transition" ||
    !theme ||
    !["tadazz-original-stage", "tadazz-classic-stage"].includes(
      theme.definition.rendererId,
    )
  ) {
    return false
  }

  const declarations =
    theme.editableElements ?? theme.definition.editableElements ?? []

  return ["theme:interim-layer", "theme:interim-art"].some((id) => {
    const declaration = declarations.find((element) => element.id === id)

    return Boolean(
      declaration &&
        !declaration.placement &&
        declaration.properties.includes("imageUrl") &&
        theme.elements?.[id]?.imageUrl,
    )
  })
}
