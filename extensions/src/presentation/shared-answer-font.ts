type AnswerSlot = {
  frame: HTMLElement
  content: HTMLElement
  flow: boolean
}

type AnswerGroup = {
  add(slot: AnswerSlot): () => void
}

const groups = new WeakMap<HTMLElement, AnswerGroup>()

/** Find the largest size that satisfies every slot at once. */
export function largestSharedAnswerFont(
  ceiling: number,
  fits: (size: number) => boolean,
): number {
  if (fits(ceiling)) {
    return ceiling
  }

  let low = 1
  let high = ceiling

  while (high - low > 0.125) {
    const candidate = (low + high) / 2

    if (fits(candidate)) {
      low = candidate
    } else {
      high = candidate
    }
  }

  return Math.floor(low * 8) / 8
}

function readSlot(slot: AnswerSlot) {
  const css = getComputedStyle(slot.frame)

  return {
    ...slot,
    font: Number.parseFloat(css.fontSize),
    width:
      slot.frame.clientWidth -
      Number.parseFloat(css.paddingLeft) -
      Number.parseFloat(css.paddingRight),
    height:
      slot.frame.clientHeight -
      Number.parseFloat(css.paddingTop) -
      Number.parseFloat(css.paddingBottom),
  }
}

function makeAnswerGroup(
  root: HTMLElement,
  getSlots: () => readonly AnswerSlot[],
) {
  let signature = ""
  let pending = false
  let stopped = false

  const fit = () => {
    pending = false
    if (stopped) {
      return
    }

    const measured = getSlots().map(readSlot)
    const slots = measured.filter(
      ({ font, width, height, flow }) =>
        font >= 1 && width > 0 && (flow || height > 0),
    )
    if (!slots.length) {
      signature = ""

      return
    }

    const nextSignature = JSON.stringify(
      slots.map(({ frame, font, width, height, flow, content }) => {
        const css = getComputedStyle(content)

        return [
          frame === content,
          font,
          width,
          flow ? null : height,
          css.fontFamily,
          css.fontWeight,
          css.letterSpacing,
          content.textContent,
        ]
      }),
    )
    if (signature === nextSignature) {
      return
    }

    const setSize = (size: number) => {
      const cssSize = `${size}px`
      for (const { content } of slots) {
        content.style.fontSize = cssSize
      }
    }
    const fits = (size: number) => {
      setSize(size)

      return slots.every(
        ({ content, width, height, flow }) =>
          content.scrollWidth <= width + 1 &&
          (flow || content.scrollHeight <= height + 1),
      )
    }

    const ceiling = Math.min(...slots.map(({ font }) => font))
    setSize(largestSharedAnswerFont(ceiling, fits))
    signature = nextSignature
  }

  const schedule = () => {
    if (pending || stopped) {
      return
    }

    pending = true
    queueMicrotask(fit)
  }
  const refreshFonts = () => {
    signature = ""
    schedule()
  }
  const observer = new ResizeObserver(schedule)
  observer.observe(root)
  const ownerFonts = root.ownerDocument.fonts
  void ownerFonts.ready.then(refreshFonts)
  ownerFonts.addEventListener("loadingdone", refreshFonts)

  return {
    schedule,
    observe: (slot: AnswerSlot) => observer.observe(slot.frame),
    unobserve: (slot: AnswerSlot) => observer.unobserve(slot.frame),
    dispose: () => {
      stopped = true
      observer.disconnect()
      ownerFonts.removeEventListener("loadingdone", refreshFonts)
    },
  }
}

export function registerSharedAnswerFont(
  root: HTMLElement,
  slot: AnswerSlot,
): () => void {
  let group = groups.get(root)

  if (!group) {
    const slots = new Set<AnswerSlot>()
    const fitting = makeAnswerGroup(root, () => [...slots])
    group = {
      add(item) {
        slots.add(item)
        fitting.observe(item)
        fitting.schedule()

        return () => {
          slots.delete(item)
          fitting.unobserve(item)
          item.content.style.removeProperty("font-size")

          if (slots.size) {
            fitting.schedule()
          } else {
            fitting.dispose()
            groups.delete(root)
          }
        }
      },
    }
    groups.set(root, group)
  }

  return group.add(slot)
}
