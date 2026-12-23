type AnswerSlot = {
  frame: HTMLElement
  content: HTMLElement
  flow: boolean
}

type AnswerGroup = {
  add(slot: AnswerSlot): () => void
}

const groups = new WeakMap<HTMLElement, AnswerGroup>()
// Some designs mount new, roomier cards for the results of a question.
let votingFit: { answers: string; size: number } | undefined

/**
 * Results keep the lettering the audience has just voted on. They become
 * smaller only when the results layout truly cannot hold it; the margin left
 * while growing is there to absorb a slightly lower box.
 */
export function settledAnswerFont(
  answers: string,
  size: number,
  results: boolean,
  fits: (size: number) => boolean = () => false,
): number {
  if (!results) {
    votingFit = { answers, size }

    return size
  }

  if (votingFit?.answers !== answers) {
    return size
  }

  return votingFit.size <= size || fits(votingFit.size) ? votingFit.size : size
}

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

/**
 * The largest size at which every word stays whole. A box that may break inside
 * words never overflows sideways, so a cut word used to count as fitting. Only
 * a string that no readable size can hold, such as a web address, may break.
 */
export function wholeWordFont(
  ceiling: number,
  fits: (size: number) => boolean,
  setWrap: (wrap: "normal" | "anywhere") => void,
  largest: typeof largestSharedAnswerFont,
): number {
  setWrap("normal")
  const size = largest(ceiling, fits)

  if (size >= Math.min(14, ceiling / 2)) {
    return size
  }

  setWrap("anywhere")

  return largest(ceiling, fits)
}

/**
 * Short captions may outgrow the theme size to use their card, up to twice it,
 * so an answer never outweighs its question. `fits` must hold at `ceiling`.
 */
export function grownSharedAnswerFont(
  ceiling: number,
  fits: (size: number) => boolean,
): number {
  let low = ceiling
  let high = ceiling * 2

  if (fits(high)) {
    return high
  }

  while (high - low > 0.125) {
    const candidate = (low + high) / 2

    if (fits(candidate)) {
      low = candidate
    } else {
      high = candidate
    }
  }

  return low === ceiling ? ceiling : Math.floor(low * 8) / 8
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

    const readSlots = () =>
      getSlots()
        .map(readSlot)
        .filter(
          ({ font, width, height, flow }) =>
            font >= 1 && width > 0 && (flow || height > 0),
        )
    let slots = readSlots()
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

    const setWrap = (wrap: string) => {
      for (const { content } of slots) {
        content.style.overflowWrap = wrap
        content.style.wordBreak = "normal"
      }
    }
    const setSize = (size: number) => {
      const cssSize = `${size}px`
      for (const { content } of slots) {
        content.style.fontSize = cssSize
      }
    }
    const fits = (size: number, slack = 0) => {
      setSize(size)

      return slots.every(
        ({ content, width, height, flow }) =>
          content.scrollWidth <= width + 1 &&
          (flow || content.scrollHeight <= height + slack),
      )
    }

    const ceiling = Math.min(...slots.map(({ font }) => font))
    // A frame that follows its text must be measured at the theme size, not at
    // the size chosen by an earlier fit.
    setSize(ceiling)
    slots = readSlots()
    let size = wholeWordFont(
      ceiling,
      (candidate) => fits(candidate),
      setWrap,
      largestSharedAnswerFont,
    )

    if (
      size === ceiling &&
      root.dataset.stageAnswerGroup !== "theme-size" &&
      slots.every(({ flow }) => !flow)
    ) {
      // Growing must neither touch the card edge nor push the card itself
      // larger. Words are already kept whole here.
      size = grownSharedAnswerFont(ceiling, (candidate) => {
        setSize(candidate)

        return slots.every((slot) => {
          const { width, height } = readSlot(slot)

          return (
            Math.abs(width - slot.width) < 1 &&
            Math.abs(height - slot.height) < 1 &&
            slot.content.scrollWidth <= slot.content.clientWidth + 1 &&
            slot.content.scrollWidth <= slot.width + 1 &&
            slot.content.scrollHeight <= slot.height * 0.94
          )
        })
      })
    }

    const scene = root.closest<HTMLElement>("[data-v4-scene]")?.dataset.v4Scene
    setSize(
      settledAnswerFont(
        // Not the theme size: a results layout with another one, as in School
        // Files, then counted as a new question and the answers grew.
        JSON.stringify(slots.map(({ content }) => content.textContent)),
        size,
        scene === "survey-results" || scene === "chosen",
        // A correct card may be a few pixels lower; the lettering's own
        // padding holds more than that.
        (voted) => fits(voted, 3),
      ),
    )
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
