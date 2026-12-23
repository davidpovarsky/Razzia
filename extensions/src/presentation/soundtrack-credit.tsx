import { useSyncExternalStore } from "react"
import { createPortal } from "react-dom"

let slot: HTMLElement | null = null
const listeners = new Set<() => void>()
const setSlot = (node: HTMLElement | null) => {
  slot = node
  listeners.forEach((listener) => {
    listener()
  })
}
const subscribe = (listener: () => void) => {
  listeners.add(listener)

  return () => listeners.delete(listener)
}

/** The free middle of the connection strip, where the music credit may stand. */
export function SoundtrackCreditSlot() {
  return (
    <span
      ref={setSlot}
      data-testid="soundtrack-credit-slot"
      className="mx-auto min-w-0 px-3 text-center text-[max(11px,0.5em)] leading-tight font-normal empty:hidden"
    />
  )
}

/**
 * The licence asks for this credit during the finale music. Printed at the
 * bottom of the whole screen, it covered the connection strip or the player's
 * name, so it stands inside the strip, or on its own line above the player bar.
 */
export function SoundtrackCredit({
  place,
}: {
  place: "controls" | "player" | "stage"
}) {
  const strip = useSyncExternalStore(
    subscribe,
    () => slot,
    () => null,
  )
  const inStrip = place === "stage" && strip
  const credit = (
    <a
      className={
        inStrip
          ? "pointer-events-auto text-inherit opacity-85 hover:opacity-100"
          : place === "controls"
            ? "order-last block w-full min-w-0 px-3 py-1 text-xs text-[color:var(--show-theme-foreground,#fff)] opacity-80 hover:opacity-100"
            : place === "player"
              ? "relative z-40 block w-full shrink-0 bg-[#211345] px-3 py-1 text-center text-xs text-white/85"
              : "absolute bottom-2 left-2 z-40 rounded px-2 py-1 text-xs text-white/70 hover:text-white"
      }
      href="/tadazz-show/music/credits.html"
      target="_blank"
      rel="noreferrer"
      data-testid="soundtrack-credit"
    >
      Cutie Patootie · Eric Matyas · soundimage.org / Epic Main Menu Theme ·
      Cleyton Kauffman
    </a>
  )

  return inStrip ? createPortal(credit, strip) : credit
}
