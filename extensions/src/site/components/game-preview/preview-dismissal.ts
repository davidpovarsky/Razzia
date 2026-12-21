/** Hover/ephemeral previews can close on blur; an explicit editor rehearsal must not. */
export function bindPreviewDismissal(
  target: EventTarget,
  close: (restoreFocus?: boolean) => void,
  closeOnWindowBlur: boolean,
) {
  const keyboard = (event: Event) => {
    if ((event as KeyboardEvent).key === "Escape" && !event.defaultPrevented) {
      event.preventDefault()
      close()
    }
  }
  const blur = () => close(false)
  target.addEventListener("keydown", keyboard)

  if (closeOnWindowBlur) {
    target.addEventListener("blur", blur)
  }

  return () => {
    target.removeEventListener("keydown", keyboard)
    target.removeEventListener("blur", blur)
  }
}
