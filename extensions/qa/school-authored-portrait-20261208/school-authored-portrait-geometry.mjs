// Existing real geometry observation plus independently authored portrait layout checks.
export function observeSchoolGeometry() {
  const stageMatches = [
    ...document.querySelectorAll(
      '.tzv4-stage[data-original-family="school-files"][data-original-version="1.1.0"]',
    ),
  ]
  const [stage] = stageMatches
  const surfaceMatches = stage
    ? [...stage.querySelectorAll(".sf-original.bms-stage")]
    : []
  const rect = (element) => {
    const r = element.getBoundingClientRect()

    return { x: r.x, y: r.y, width: r.width, height: r.height }
  }
  const viewport = { x: 0, y: 0, width: innerWidth, height: innerHeight }
  const intersect = (a, b, { x, y }) => {
    const left = x ? Math.max(a.x, b.x) : a.x
    const top = y ? Math.max(a.y, b.y) : a.y
    const right = x ? Math.min(a.x + a.width, b.x + b.width) : a.x + a.width
    const bottom = y ? Math.min(a.y + a.height, b.y + b.height) : a.y + a.height

    return {
      x: left,
      y: top,
      width: Math.max(0, right - left),
      height: Math.max(0, bottom - top),
    }
  }
  const parent = (element) => {
    if (element.parentElement) {
      return element.parentElement
    }

    const root = element.getRootNode()

    return root instanceof ShadowRoot ? root.host : null
  }
  const describe = (element) => {
    if (!element) {
      return null
    }

    let clip = { ...viewport }
    let opacity = 1
    let painted = true
    let supported = true
    const ancestors = []
    let node = element
    for (let depth = 0; node && depth < 32; depth += 1) {
      const style = getComputedStyle(node)
      const ownOpacity = Number(style.opacity)
      const transform = new DOMMatrix(
        style.transform === "none" ? undefined : style.transform,
      )

      if (
        !Number.isFinite(ownOpacity) ||
        !transform.is2D ||
        transform.b !== 0 ||
        transform.c !== 0 ||
        transform.a <= 0 ||
        transform.d <= 0
      ) {
        supported = false
      }

      opacity *= ownOpacity

      if (style.display === "none" || style.visibility !== "visible") {
        painted = false
      }

      const rx = rect(node)
      const clipX = ["hidden", "clip", "auto", "scroll"].includes(
        style.overflowX,
      )
      const clipY = ["hidden", "clip", "auto", "scroll"].includes(
        style.overflowY,
      )

      if ((clipX || clipY) && style.display !== "contents") {
        if (!(node.offsetWidth > 0 && node.offsetHeight > 0)) {
          supported = false
        } else {
          const sx = rx.width / node.offsetWidth
          const sy = rx.height / node.offsetHeight
          clip = intersect(
            clip,
            {
              x: rx.x + node.clientLeft * sx,
              y: rx.y + node.clientTop * sy,
              width: node.clientWidth * sx,
              height: node.clientHeight * sy,
            },
            { x: clipX, y: clipY },
          )
        }
      }

      ancestors.push({
        tag: node.tagName,
        className: String(node.className).slice(0, 256),
        display: style.display,
        visibility: style.visibility,
        opacity: ownOpacity,
        overflowX: style.overflowX,
        overflowY: style.overflowY,
        transform: style.transform,
        transformMatrix: {
          is2D: transform.is2D,
          a: transform.a,
          b: transform.b,
          c: transform.c,
          d: transform.d,
          e: transform.e,
          f: transform.f,
        },
        transformSupported:
          transform.is2D &&
          transform.b === 0 &&
          transform.c === 0 &&
          transform.a > 0 &&
          transform.d > 0,
      })
      node = parent(node)
    }

    if (node !== null) {
      supported = false
    }

    const style = getComputedStyle(element)

    return {
      rect: rect(element),
      clip,
      painted: painted && Number.isFinite(opacity) && opacity > 0.01,
      supported,
      opacity,
      text: (element.textContent ?? "").trim(),
      computedFontSize: Number.parseFloat(style.fontSize),
      computedFontWeight: Number(style.fontWeight),
      computedLineHeight: Number.parseFloat(style.lineHeight),
      fitOverflow: element.dataset.fitOverflow ?? null,
      ancestors,
    }
  }
  const localViewport = stage?.closest('[data-testid="tadazz-stage-viewport"]')
  const scene = stage?.querySelector(".sf-original .bms-scene.bms-quiz")
  const question = stage?.querySelector(".sf-original .og-question-text")
  const cards = stage
    ? [
        ...stage.querySelectorAll(
          '.sf-original [data-v4="answer-cards"] [data-v4-choice]',
        ),
      ]
    : []

  return {
    schemaVersion: 1,
    stageCount: stageMatches.length,
    surfaceCount: surfaceMatches.length,
    viewport,
    stageViewport: localViewport
      ? {
          ...describe(localViewport),
          clientWidth: localViewport.clientWidth,
          clientHeight: localViewport.clientHeight,
        }
      : null,
    stage: stage
      ? {
          ...describe(stage),
          clientWidth: stage.clientWidth,
          clientHeight: stage.clientHeight,
        }
      : null,
    surface: surfaceMatches[0]
      ? {
          ...describe(surfaceMatches[0]),
          clientWidth: surfaceMatches[0].clientWidth,
          clientHeight: surfaceMatches[0].clientHeight,
          containerType: getComputedStyle(surfaceMatches[0]).containerType,
          containerName: getComputedStyle(surfaceMatches[0]).containerName,
        }
      : null,
    scene: scene
      ? {
          ...describe(scene),
          overflowY: getComputedStyle(scene).overflowY,
          clientHeight: scene.clientHeight,
          scrollHeight: scene.scrollHeight,
        }
      : null,
    question: describe(question),
    questionText: describe(question?.querySelector(":scope > .stage-fit-text")),
    cards: cards.map((card) => {
      const label = card.querySelector(".og-choice-title")

      return {
        index: card.getAttribute("data-v4-choice"),
        card: describe(card),
        body: describe(card.querySelector(".og-choice-body")),
        label: describe(label),
        text: describe(label?.querySelector(":scope > .stage-fit-text")),
      }
    }),
    observationIsAtomicAcrossNodes: false,
    noDomOrClockWrites: true,
    phoneReadabilityAcceptanceClaim: false,
  }
}

export function schoolGeometryIssues(snapshot, expectedPortrait = false) {
  const issues = []
  const finiteRect = (r) =>
    r &&
    ["x", "y", "width", "height"].every((key) => Number.isFinite(r[key])) &&
    r.width > 0 &&
    r.height > 0
  const finiteClip = (r) =>
    r &&
    ["x", "y", "width", "height"].every((key) => Number.isFinite(r[key])) &&
    r.width >= 0 &&
    r.height >= 0
  const inside = (a, b) =>
    finiteRect(a) &&
    finiteRect(b) &&
    a.x >= b.x - 1 &&
    a.y >= b.y - 1 &&
    a.x + a.width <= b.x + b.width + 1 &&
    a.y + a.height <= b.y + b.height + 1

  if (
    !snapshot ||
    snapshot.schemaVersion !== 1 ||
    !Array.isArray(snapshot.cards)
  ) {
    return ["INVALID_SNAPSHOT"]
  }

  if (snapshot.stageCount !== 1 || snapshot.surfaceCount !== 1) {
    issues.push("NATIVE_SCHOOL_IDENTITY")
  }

  const { stage } = snapshot
  const localViewport = snapshot.stageViewport
  const expectedHeight = expectedPortrait
    ? (1920 * localViewport?.clientHeight) / localViewport?.clientWidth
    : 1080
  const heightMatches = (value) =>
    expectedPortrait
      ? Number.isFinite(value) &&
        Number.isFinite(expectedHeight) &&
        Math.abs(value - expectedHeight) <= 1
      : value === 1080

  if (
    expectedPortrait &&
    !(
      localViewport?.clientWidth > 0 &&
      localViewport.clientHeight >= localViewport.clientWidth
    )
  ) {
    issues.push("PORTRAIT_LOCAL_SURFACE")
  }

  if (
    !stage ||
    stage.clientWidth !== 1920 ||
    !heightMatches(stage.clientHeight) ||
    !finiteRect(stage.rect)
  ) {
    issues.push("STAGE_COORDINATES")
  }

  if (
    !stage?.painted ||
    !stage?.supported ||
    !inside(stage?.rect, stage?.clip)
  ) {
    issues.push("STAGE_NOT_FULLY_PAINTED")
  }

  if (
    !snapshot.surface ||
    snapshot.surface.clientWidth !== 1920 ||
    !heightMatches(snapshot.surface.clientHeight)
  ) {
    issues.push("SCHOOL_SURFACE_COORDINATES")
  }

  const check = (node, prefix) => {
    if (
      !node ||
      !finiteRect(node.rect) ||
      !finiteClip(node.clip) ||
      !Number.isFinite(node.computedFontSize) ||
      node.computedFontSize <= 0
    ) {
      issues.push(`${prefix}_INVALID`)

      return
    }

    if (!node.supported || !node.painted) {
      issues.push(`${prefix}_NOT_PAINTED`)
    }

    if (!inside(node.rect, stage?.rect) || !inside(node.rect, node.clip)) {
      issues.push(`${prefix}_CLIPPED`)
    }
  }
  check(snapshot.question, "QUESTION")
  check(snapshot.questionText, "QUESTION_TEXT")

  if (snapshot.question?.text !== "Which answer matches this question?") {
    issues.push("QUESTION_IDENTITY")
  }

  if (snapshot.question?.fitOverflow !== "false") {
    issues.push("QUESTION_FIT_OVERFLOW")
  }

  if (!inside(snapshot.questionText?.rect, snapshot.question?.rect)) {
    issues.push("QUESTION_TEXT_OUTSIDE_SLOT")
  }

  if (snapshot.cards.map((x) => x.index).join(",") !== "0,1,2,3") {
    issues.push("ANSWER_IDENTITIES")
  }

  for (const [index, card] of snapshot.cards.entries()) {
    const suffix = `:${index}`
    for (const [key, prefix] of [
      ["card", "ANSWER"],
      ["body", "ANSWER_BODY"],
      ["label", "ANSWER_LABEL"],
      ["text", "ANSWER_TEXT"],
    ]) {
      check(card[key], prefix + suffix)
    }

    if (card.label?.fitOverflow !== "false") {
      issues.push(`ANSWER_FIT_OVERFLOW${suffix}`)
    }

    if (!inside(card.text?.rect, card.label?.rect)) {
      issues.push(`ANSWER_TEXT_OUTSIDE_SLOT${suffix}`)
    }

    const expected = [
      "Answer One",
      "Answer Two",
      "Answer Three",
      "Answer Four",
    ][index]

    if (card.label?.text !== expected || card.text?.text !== expected) {
      issues.push(`ANSWER_TEXT_IDENTITY${suffix}`)
    }
  }

  if (expectedPortrait) {
    const close = (value, expected) =>
      Number.isFinite(value) &&
      Number.isFinite(expected) &&
      Math.abs(value - expected) <= 1
    const filled =
      finiteRect(stage?.rect) &&
      finiteRect(localViewport?.rect) &&
      ["x", "y", "width", "height"].every((key) =>
        close(stage.rect[key], localViewport.rect[key]),
      )

    if (!filled) {
      issues.push("PORTRAIT_SURFACE_NOT_FILLED")
    }

    if (snapshot.scene?.overflowY !== "auto") {
      issues.push("AUTHORED_PORTRAIT_SCROLL_POLICY")
    }

    const questionFont = snapshot.surface?.clientWidth * 0.065
    const answerFont = snapshot.surface?.clientWidth * 0.04

    if (
      !close(snapshot.question?.computedFontSize, questionFont) ||
      !close(snapshot.questionText?.computedFontSize, questionFont)
    ) {
      issues.push("AUTHORED_QUESTION_PORTRAIT_FONT")
    }

    if (
      snapshot.question?.computedFontWeight !== 900 ||
      !close(snapshot.question?.computedLineHeight, questionFont * 1.12)
    ) {
      issues.push("AUTHORED_QUESTION_PORTRAIT_TYPOGRAPHY")
    }

    for (const [index, card] of snapshot.cards.entries()) {
      if (
        !close(card.label?.computedFontSize, answerFont) ||
        !close(card.text?.computedFontSize, answerFont)
      ) {
        issues.push(`AUTHORED_ANSWER_PORTRAIT_FONT:${index}`)
      }

      if (
        card.label?.computedFontWeight !== 900 ||
        !close(card.label?.computedLineHeight, answerFont * 1.25)
      ) {
        issues.push(`AUTHORED_ANSWER_PORTRAIT_TYPOGRAPHY:${index}`)
      }

      const previous = snapshot.cards[index - 1]?.card?.rect

      if (
        previous &&
        !(card.card?.rect.y >= previous.y + previous.height - 1)
      ) {
        issues.push(`AUTHORED_VERTICAL_ANSWER_ORDER:${index}`)
      }
    }
  }

  return issues
}

// Independent paint observations for the authored School palette. No DOM writes.
export function observeSchoolArtwork() {
  const stages = [
    ...document.querySelectorAll(
      '.tzv4-stage[data-original-family="school-files"][data-original-version="1.1.0"]',
    ),
  ]
  const [stage] = stages
  const surfaces = stage
    ? [...stage.querySelectorAll(".sf-original.bms-stage")]
    : []
  const describe = (node) => {
    if (!node) {
      return null
    }

    const style = getComputedStyle(node)
    const box = node.getBoundingClientRect()
    const ancestors = []
    let current = node

    for (let depth = 0; current && depth < 32; depth += 1) {
      const currentStyle = getComputedStyle(current)
      ancestors.push({
        tag: current.tagName,
        className: String(current.className).slice(0, 128),
        display: currentStyle.display,
        visibility: currentStyle.visibility,
        opacity: Number(currentStyle.opacity),
      })
      const root = current.getRootNode()
      current =
        current.parentElement ?? (root instanceof ShadowRoot ? root.host : null)
    }

    return {
      rect: { x: box.x, y: box.y, width: box.width, height: box.height },
      text: (node.textContent ?? "").trim(),
      color: style.color,
      background: style.backgroundColor,
      backgroundImage: style.backgroundImage,
      borderColors: [
        style.borderTopColor,
        style.borderRightColor,
        style.borderBottomColor,
        style.borderLeftColor,
      ],
      outline: style.outline,
      boxShadow: style.boxShadow,
      fontSize: style.fontSize,
      visibility: style.visibility,
      opacity: Number(style.opacity),
      ariaHidden: node.getAttribute("aria-hidden"),
      ancestors,
      ancestryComplete: current === null,
    }
  }
  const cards = stage
    ? [
        ...stage.querySelectorAll(
          '.sf-original [data-v4="answer-cards"] [data-v4-choice]',
        ),
      ]
    : []

  return {
    schemaVersion: 1,
    stageCount: stages.length,
    surfaceCount: surfaces.length,
    at: performance.now(),
    cards: cards.map((card) => ({
      index: card.getAttribute("data-v4-choice"),
      disabled: card instanceof HTMLButtonElement ? card.disabled : null,
      selected: card.classList.contains("is-selected"),
      correct: card.classList.contains("is-correct"),
      incorrect: card.classList.contains("is-incorrect"),
      favourite: card.classList.contains("is-favourite"),
      selectable: card.classList.contains("is-selectable"),
      card: describe(card),
      label: describe(card.querySelector(".og-choice-title")),
      number: describe(card.querySelector(".og-choice-number")),
      badge: describe(card.querySelector(".answer-result-badge")),
      percentage: describe(card.querySelector(".result-percentage")),
      counts: {
        label: card.querySelectorAll(".og-choice-title").length,
        number: card.querySelectorAll(".og-choice-number").length,
        badge: card.querySelectorAll(".answer-result-badge").length,
        percentage: card.querySelectorAll(".result-percentage").length,
      },
    })),
    observationIsAtomicAcrossNodes: false,
    noDomOrClockWrites: true,
  }
}

// RGB literals are independently transcribed from original BMS style.css e017c7a1.
// Native state classes are observed, not created or modified by this observer.
export function schoolArtworkIssues(snapshot, checkpoint = "normal") {
  const issues = []
  const terminal = checkpoint === "terminal"
  const validCheckpoints = ["normal", "selected", "terminal"]

  if (
    !validCheckpoints.includes(checkpoint) ||
    !snapshot ||
    snapshot.schemaVersion !== 1 ||
    !Array.isArray(snapshot.cards)
  ) {
    return ["INVALID_ARTWORK_SNAPSHOT"]
  }

  if (snapshot.stageCount !== 1 || snapshot.surfaceCount !== 1) {
    issues.push("ARTWORK_NATIVE_SCHOOL_IDENTITY")
  }

  if (snapshot.cards.map((card) => card.index).join(",") !== "0,1,2,3") {
    issues.push("ARTWORK_ANSWER_IDENTITIES")
  }

  const painted = (node) =>
    Boolean(
      node &&
      node.ancestryComplete &&
      node.rect &&
      ["x", "y", "width", "height"].every((key) =>
        Number.isFinite(node.rect[key]),
      ) &&
      node.rect.width > 0 &&
      node.rect.height > 0 &&
      Array.isArray(node.ancestors) &&
      node.ancestors.length > 0 &&
      node.ancestors.every(
        (ancestor) =>
          ancestor.display !== "none" &&
          ancestor.visibility === "visible" &&
          Number.isFinite(ancestor.opacity) &&
          ancestor.opacity > 0,
      ) &&
      node.ancestors.reduce(
        (opacity, ancestor) => opacity * ancestor.opacity,
        1,
      ) > 0.01,
    )
  const numberBackgrounds = [
    "rgb(200, 179, 241)",
    "rgb(250, 197, 166)",
    "rgb(138, 223, 199)",
    "rgb(247, 200, 109)",
  ]

  for (const [index, card] of snapshot.cards.entries()) {
    const selected = checkpoint !== "normal" && index === 1
    const correct = terminal && index === 2
    const suffix = `:${index}`
    let background = "rgb(255, 247, 233)"
    let border = "rgba(0, 0, 0, 0)"

    if (selected) {
      background = "rgb(255, 240, 232)"
      border = "rgb(251, 145, 126)"
    }

    if (correct) {
      background = "rgb(239, 255, 247)"
      border = "rgb(92, 199, 166)"
    }

    if (
      card.selected !== selected ||
      card.correct !== correct ||
      card.favourite !== correct ||
      card.incorrect !== (terminal && !correct)
    ) {
      issues.push(`ARTWORK_NATIVE_STATES${suffix}`)
    }

    if (card.disabled !== true || card.selectable !== false) {
      issues.push(`ARTWORK_INPUT_AUTHORITY${suffix}`)
    }

    if (
      card.card?.background !== background ||
      card.card?.backgroundImage !== "none"
    ) {
      issues.push(`AUTHORED_CARD_BACKGROUND${suffix}`)
    }

    if (
      card.card?.color !== "rgb(36, 26, 54)" ||
      card.label?.color !== "rgb(36, 26, 54)"
    ) {
      issues.push(`AUTHORED_CARD_INK${suffix}`)
    }

    if (
      !Array.isArray(card.card?.borderColors) ||
      card.card.borderColors.length !== 4 ||
      card.card.borderColors.some((color) => color !== border)
    ) {
      issues.push(`AUTHORED_CARD_STATE_BORDER${suffix}`)
    }

    if (
      card.number?.background !== numberBackgrounds[index] ||
      card.number?.backgroundImage !== "none" ||
      card.number?.color !== "rgb(51, 32, 65)"
    ) {
      issues.push(`AUTHORED_NUMBER_PALETTE${suffix}`)
    }

    for (const key of ["label", "number", "badge", "percentage"]) {
      if (card.counts?.[key] !== 1) {
        issues.push(`ARTWORK_NODE_IDENTITY:${key}${suffix}`)
      }
    }

    for (const key of ["card", "label", "number"]) {
      if (!painted(card[key])) {
        issues.push(`ARTWORK_NOT_PAINTED:${key}${suffix}`)
      }
    }

    if (correct) {
      if (
        !painted(card.badge) ||
        card.badge?.ariaHidden !== "false" ||
        !card.badge?.text
      ) {
        issues.push(`ARTWORK_CORRECT_BADGE_NOT_PAINTED${suffix}`)
      }

      if (
        card.badge?.background !== "rgb(138, 223, 199)" ||
        card.badge?.backgroundImage !== "none" ||
        card.badge?.color !== "rgb(36, 26, 54)"
      ) {
        issues.push(`AUTHORED_CORRECT_BADGE_PALETTE${suffix}`)
      }
    } else if (
      card.badge?.ariaHidden !== "true" ||
      card.badge?.visibility !== "hidden" ||
      painted(card.badge)
    ) {
      issues.push(`ARTWORK_PREMATURE_OR_WRONG_BADGE${suffix}`)
    }

    if (terminal) {
      if (
        !painted(card.percentage) ||
        card.percentage?.text !== ["20%", "10%", "60%", "10%"][index]
      ) {
        issues.push(`ARTWORK_TERMINAL_PERCENTAGE${suffix}`)
      }

      if (card.percentage?.color !== "rgb(93, 73, 108)") {
        issues.push(`AUTHORED_PERCENTAGE_INK${suffix}`)
      }
    } else if (
      card.percentage?.visibility !== "hidden" ||
      card.percentage?.text !== "" ||
      painted(card.percentage)
    ) {
      issues.push(`ARTWORK_PREMATURE_PERCENTAGE${suffix}`)
    }
  }

  return issues
}
