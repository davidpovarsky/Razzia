/** Product identity is compiled code, independent of game skins and manifests. */
export const TADAZZ_PRODUCT_NAME = "TADAZZ!"

export const TADAZZ_PRODUCT_LOGO_URL = "/tadazz-show/v4/tadazz-brand-logo.png"

/**
 * One rule for every game: the Tadazz logo opens a game (ident, cover and the
 * join screen) and signs the shared closing curtain. No screen in between shows
 * it, so stage scenes never draw it. Surfaces that also host the join screen ask
 * here whether the game is still waiting to start.
 */
export function showsJoinScreenLogo(
  status: string | null | undefined,
  phase?: string | null,
): boolean {
  if (phase && phase !== "lobby") {
    return false
  }

  return (
    !status ||
    status === "SHOW_ROOM" ||
    (status === "WAIT" && phase === "lobby")
  )
}

export const RAZZIA_THEME_ID = "razzia-original"
