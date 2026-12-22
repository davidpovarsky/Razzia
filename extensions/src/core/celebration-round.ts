interface RoundScene {
  kind: string
  birthday?: object
  throughTheYears?: string
}

/** Birthday and anniversary rounds carry a marker, not a number: count them. */
export function authoredCelebrationRound(
  themeId: string | undefined,
  scenes: Iterable<RoundScene | undefined>,
): number | undefined {
  if (themeId !== "birthday-spotlight" && themeId !== "through-the-years") {
    return undefined
  }

  let round = 0

  for (const scene of scenes) {
    if (scene?.kind !== "transition") {
      continue
    }

    const birthday: { kind?: string } | undefined = scene.birthday

    if (
      themeId === "birthday-spotlight"
        ? birthday?.kind === "round"
        : scene.throughTheYears === "round"
    ) {
      round += 1
    }
  }

  return round || undefined
}
