import test from "node:test"
import assert from "node:assert/strict"
import {
  schoolGeometryIssues,
  schoolArtworkIssues,
} from "./school-authored-portrait-geometry.mjs"

function positive() {
  const rect = { x: 0, y: 312.3125, width: 390, height: 219.375 }
  const part = (text, r = { x: 20, y: 350, width: 100, height: 30 }) => ({
    rect: { ...r },
    clip: { ...rect },
    painted: true,
    supported: true,
    computedFontSize: 48,
    text,
    fitOverflow: "false",
  })

  return {
    schemaVersion: 1,
    stageCount: 1,
    surfaceCount: 1,
    stage: { ...part("", rect), clientWidth: 1920, clientHeight: 1080 },
    surface: { ...part("", rect), clientWidth: 1920, clientHeight: 1080 },
    question: part("Which answer matches this question?"),
    questionText: part("Which answer matches this question?"),
    cards: ["Answer One", "Answer Two", "Answer Three", "Answer Four"].map(
      (text, index) => ({
        index: String(index),
        card: part(text),
        body: part(text),
        label: part(text),
        text: part(text),
      }),
    ),
  }
}
test("all four fully visible native cards and their text are admitted", () =>
  assert.deepEqual(schoolGeometryIssues(positive()), []))
test("missing fourth answer is rejected", () => {
  const value = positive()
  value.cards.pop()
  assert(schoolGeometryIssues(value).includes("ANSWER_IDENTITIES"))
})
test("partially clipped fourth answer is rejected despite positive dimensions", () => {
  const value = positive()
  value.cards[3].card.rect.x = 380
  assert(schoolGeometryIssues(value).includes("ANSWER:3_CLIPPED"))
})
test("answer text outside its reserved slot is rejected", () => {
  const value = positive()
  value.cards[2].text.rect.y += 40
  assert(schoolGeometryIssues(value).includes("ANSWER_TEXT_OUTSIDE_SLOT:2"))
})
test("hidden composed answer is rejected", () => {
  const value = positive()
  value.cards[1].card.painted = false
  assert(schoolGeometryIssues(value).includes("ANSWER:1_NOT_PAINTED"))
})
test("fitted question overflow is rejected while parent geometry is positive", () => {
  const value = positive()
  value.question.fitOverflow = "true"
  assert(schoolGeometryIssues(value).includes("QUESTION_FIT_OVERFLOW"))
})
test("changing the native canvas to phone dimensions is rejected", () => {
  const value = positive()
  value.stage.clientWidth = 390
  value.stage.clientHeight = 844
  assert(schoolGeometryIssues(value).includes("STAGE_COORDINATES"))
})
test("nonfinite or zero fitted font metadata is rejected", () => {
  const value = positive()
  value.cards[0].text.computedFontSize = 0
  assert(schoolGeometryIssues(value).includes("ANSWER_TEXT:0_INVALID"))
})
test("fully clipped fourth answer with zero-area clip is a clipping failure", () => {
  const value = positive()
  value.cards[3].card.clip.width = 0
  value.cards[3].card.clip.height = 0
  const issues = schoolGeometryIssues(value)
  assert(issues.includes("ANSWER:3_CLIPPED"))
  assert(!issues.includes("ANSWER:3_INVALID"))
})

// The following are synthetic oracle controls, not observed browser records.
// Typography literals are independently transcribed from the original BMS CSS.
function authoredPortrait() {
  const value = positive()
  const viewport = { x: 0, y: 0, width: 390, height: 844 }
  const height = (1920 * 844) / 390
  value.scene = { overflowY: "auto" }
  value.stageViewport = {
    rect: { ...viewport },
    clientWidth: 390,
    clientHeight: 844,
  }
  for (const surface of [value.stage, value.surface]) {
    surface.rect = { ...viewport }
    surface.clip = { ...viewport }
    surface.clientHeight = Math.round(height)
  }
  const place = (node, y, { font, lineHeight }) => {
    node.rect = { x: 30, y, width: 300, height: 40 }
    node.clip = { ...viewport }
    node.computedFontSize = font
    node.computedFontWeight = 900
    node.computedLineHeight = lineHeight
  }
  place(value.question, 50, { font: 124.8, lineHeight: 139.776 })
  place(value.questionText, 50, { font: 124.8, lineHeight: 139.776 })
  for (const [index, card] of value.cards.entries()) {
    for (const node of [card.card, card.body, card.label, card.text]) {
      place(node, 250 + index * 100, { font: 76.8, lineHeight: 96 })
    }
  }

  return value
}

test("authored portrait proportions and all four vertical answers are admitted", () => {
  assert.deepEqual(schoolGeometryIssues(authoredPortrait(), true), [])
})

test("disabled portrait activation retains the short canvas and is rejected", () => {
  const value = authoredPortrait()
  for (const surface of [value.stage, value.surface]) {
    surface.clientHeight = 1080
    surface.rect = { x: 0, y: 312.3125, width: 390, height: 219.375 }
  }
  const issues = schoolGeometryIssues(value, true)
  assert(issues.includes("STAGE_COORDINATES"))
  assert(issues.includes("PORTRAIT_SURFACE_NOT_FILLED"))
})

test("desktop inherited fonts and a shrunk fitted child are rejected", () => {
  const value = authoredPortrait()
  value.question.computedFontSize = 72
  value.cards[3].text.computedFontSize = 30.72
  const issues = schoolGeometryIssues(value, true)
  assert(issues.includes("AUTHORED_QUESTION_PORTRAIT_FONT"))
  assert(issues.includes("AUTHORED_ANSWER_PORTRAIT_FONT:3"))
})

test("two-column answer rows do not satisfy the authored portrait stack", () => {
  const value = authoredPortrait()
  value.cards[1].card.rect.y = value.cards[0].card.rect.y
  assert(
    schoolGeometryIssues(value, true).includes(
      "AUTHORED_VERTICAL_ANSWER_ORDER:1",
    ),
  )
})

test("portrait admission follows the available surface rather than page shape", () => {
  const value = authoredPortrait()
  value.stageViewport.clientWidth = 1440
  value.stageViewport.clientHeight = 900
  assert(schoolGeometryIssues(value, true).includes("PORTRAIT_LOCAL_SURFACE"))
})

test("the original landscape coordinate contract retains exact height", () => {
  const value = positive()
  value.stage.clientHeight = 1081
  assert(schoolGeometryIssues(value).includes("STAGE_COORDINATES"))
})

test("the authored portrait scene retains native vertical overflow", () => {
  const value = authoredPortrait()
  value.scene.overflowY = "hidden"
  assert(
    schoolGeometryIssues(value, true).includes(
      "AUTHORED_PORTRAIT_SCROLL_POLICY",
    ),
  )
})

// Synthetic paint snapshots below use independent original BMS color literals.
// They are oracle controls, not historical browser observations.
function authoredArtwork(checkpoint = "normal") {
  const node = () => ({
    rect: { x: 10, y: 10, width: 100, height: 30 },
    text: "Answer",
    color: "rgb(36, 26, 54)",
    background: "rgb(255, 247, 233)",
    backgroundImage: "none",
    borderColors: Array.from({ length: 4 }, () => "rgba(0, 0, 0, 0)"),
    visibility: "visible",
    opacity: 1,
    ariaHidden: null,
    ancestryComplete: true,
    ancestors: [{ display: "block", visibility: "visible", opacity: 1 }],
  })
  const hidden = () => {
    const value = node()
    value.visibility = "hidden"
    value.ariaHidden = "true"
    value.text = ""
    value.ancestors[0].visibility = "hidden"

    return value
  }
  const terminal = checkpoint === "terminal"
  const cards = Array.from({ length: 4 }, (_, index) => {
    const selected = checkpoint !== "normal" && index === 1
    const correct = terminal && index === 2
    const value = {
      index: String(index),
      disabled: true,
      selectable: false,
      selected,
      correct,
      incorrect: terminal && !correct,
      favourite: correct,
      card: node(),
      label: node(),
      number: node(),
      badge: hidden(),
      percentage: hidden(),
      counts: { label: 1, number: 1, badge: 1, percentage: 1 },
    }
    value.number.background = [
      "rgb(200, 179, 241)",
      "rgb(250, 197, 166)",
      "rgb(138, 223, 199)",
      "rgb(247, 200, 109)",
    ][index]
    value.number.color = "rgb(51, 32, 65)"

    if (selected) {
      value.card.background = "rgb(255, 240, 232)"
      value.card.borderColors.fill("rgb(251, 145, 126)")
    }

    if (correct) {
      value.card.background = "rgb(239, 255, 247)"
      value.card.borderColors.fill("rgb(92, 199, 166)")
      value.badge = node()
      value.badge.background = "rgb(138, 223, 199)"
      value.badge.ariaHidden = "false"
      value.badge.text = "Correct answer"
    }

    if (terminal) {
      value.percentage = node()
      value.percentage.text = ["20%", "10%", "60%", "10%"][index]
      value.percentage.color = "rgb(93, 73, 108)"
    }

    return value
  })

  return { schemaVersion: 1, stageCount: 1, surfaceCount: 1, cards }
}

test("authored paper palette admits normal selected and terminal native snapshots", () => {
  for (const checkpoint of ["normal", "selected", "terminal"]) {
    assert.deepEqual(
      schoolArtworkIssues(authoredArtwork(checkpoint), checkpoint),
      [],
    )
  }
})

test("generic navy paper light ink and changed number colors are rejected independently", () => {
  for (const [key, color, issue] of [
    ["background", "rgb(22, 38, 60)", "AUTHORED_CARD_BACKGROUND:0"],
    ["color", "rgb(255, 245, 223)", "AUTHORED_CARD_INK:0"],
  ]) {
    const value = authoredArtwork()
    value.cards[0].card[key] = color
    assert(schoolArtworkIssues(value).includes(issue))
  }

  const number = authoredArtwork()
  number.cards[0].number.background = "rgba(0, 0, 0, 0)"
  assert(schoolArtworkIssues(number).includes("AUTHORED_NUMBER_PALETTE:0"))
})

test("authored selected and correct paint cannot substitute for native state and input guards", () => {
  const selected = authoredArtwork("selected")
  selected.cards[1].card.background = "rgb(255, 247, 233)"
  assert(
    schoolArtworkIssues(selected, "selected").includes(
      "AUTHORED_CARD_BACKGROUND:1",
    ),
  )

  const correct = authoredArtwork("terminal")
  correct.cards[2].card.borderColors.fill("rgb(247, 200, 109)")
  assert(
    schoolArtworkIssues(correct, "terminal").includes(
      "AUTHORED_CARD_STATE_BORDER:2",
    ),
  )

  const native = authoredArtwork("terminal")
  native.cards[2].correct = false
  assert(
    schoolArtworkIssues(native, "terminal").includes("ARTWORK_NATIVE_STATES:2"),
  )

  const enabled = authoredArtwork("selected")
  enabled.cards[1].disabled = false
  assert(
    schoolArtworkIssues(enabled, "selected").includes(
      "ARTWORK_INPUT_AUTHORITY:1",
    ),
  )
})

test("native badge and percentages require their authored paint and terminal visibility", () => {
  const badge = authoredArtwork("terminal")
  badge.cards[2].badge.background = "rgb(237, 255, 93)"
  assert(
    schoolArtworkIssues(badge, "terminal").includes(
      "AUTHORED_CORRECT_BADGE_PALETTE:2",
    ),
  )

  const hidden = authoredArtwork("terminal")
  hidden.cards[2].badge.ancestors[0].opacity = 0
  assert(
    schoolArtworkIssues(hidden, "terminal").includes(
      "ARTWORK_CORRECT_BADGE_NOT_PAINTED:2",
    ),
  )

  const percentage = authoredArtwork("terminal")
  percentage.cards[0].percentage.color = "rgb(247, 200, 109)"
  assert(
    schoolArtworkIssues(percentage, "terminal").includes(
      "AUTHORED_PERCENTAGE_INK:0",
    ),
  )

  const wrong = authoredArtwork("terminal")
  wrong.cards[2].percentage.text = "59%"
  assert(
    schoolArtworkIssues(wrong, "terminal").includes(
      "ARTWORK_TERMINAL_PERCENTAGE:2",
    ),
  )
})

test("paper style observations cannot admit hidden duplicate or prematurely revealed answers", () => {
  const hidden = authoredArtwork()
  hidden.cards[0].label.ancestors[0].opacity = 0
  assert(schoolArtworkIssues(hidden).includes("ARTWORK_NOT_PAINTED:label:0"))

  const duplicate = authoredArtwork()
  duplicate.cards[0].counts.number = 2
  assert(
    schoolArtworkIssues(duplicate).includes("ARTWORK_NODE_IDENTITY:number:0"),
  )

  const early = authoredArtwork()
  early.cards[2].badge = structuredClone(
    authoredArtwork("terminal").cards[2].badge,
  )
  assert(
    schoolArtworkIssues(early).includes("ARTWORK_PREMATURE_OR_WRONG_BADGE:2"),
  )

  const wrongIdentity = authoredArtwork()
  wrongIdentity.stageCount = 2
  assert(
    schoolArtworkIssues(wrongIdentity).includes(
      "ARTWORK_NATIVE_SCHOOL_IDENTITY",
    ),
  )
})
