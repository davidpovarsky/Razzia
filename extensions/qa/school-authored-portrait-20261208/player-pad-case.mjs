import assert from "node:assert/strict"

export function observePlayerPadBoundary() {
  const stage = document.querySelector(
    '.tzv4-stage[data-original-family="school-files"][data-original-version="1.1.0"]',
  )
  const viewport = stage?.closest('[data-testid="tadazz-stage-viewport"]')
  const pad = document.querySelector('[data-testid="tadazz-answer-pad"]')
  const rect = (node) => {
    if (!node) {
      return null
    }

    const box = node.getBoundingClientRect()

    return { x: box.x, y: box.y, width: box.width, height: box.height }
  }
  const visibility = (node) => {
    let opacity = 1
    let visible = Boolean(node?.isConnected)
    for (let current = node; current;) {
      const style = getComputedStyle(current)
      opacity *= Number(style.opacity)
      visible &&= style.display !== "none" && style.visibility === "visible"
      const root = current.getRootNode()
      current =
        current.parentElement ?? (root instanceof ShadowRoot ? root.host : null)
    }

    return visible && Number.isFinite(opacity) && opacity > 0.01
  }

  return {
    stage: rect(stage),
    viewport: rect(viewport),
    localViewport: viewport
      ? { width: viewport.clientWidth, height: viewport.clientHeight }
      : null,
    pad: rect(pad),
    stageContainsPad: Boolean(stage && pad && stage.contains(pad)),
    stagePainted: visibility(stage),
    padPainted: visibility(pad),
    questionKey: stage?.getAttribute("data-question-key") ?? null,
    fixture: window.schoolPortraitQA.inspectPlayerPad(),
    screen: { width: innerWidth, height: innerHeight },
  }
}

export function assertPlayerPadBoundary(snapshot) {
  const finiteRect = (rect) =>
    rect &&
    ["x", "y", "width", "height"].every((key) => Number.isFinite(rect[key])) &&
    rect.width > 0 &&
    rect.height > 0
  assert(
    snapshot.fixture.role === "player" && snapshot.fixture.enabled,
    "Actual player-role component composition is required",
  )
  assert(
    finiteRect(snapshot.stage) &&
      finiteRect(snapshot.viewport) &&
      finiteRect(snapshot.pad),
    "Real Stage, viewport and external pad must have positive bounds",
  )
  assert(
    snapshot.stagePainted && snapshot.padPainted,
    "Stage and external native pad must remain composed-painted",
  )
  assert.equal(
    snapshot.stageContainsPad,
    false,
    "The native player answer pad must remain outside the stage",
  )
  assert(
    snapshot.localViewport.width > 0 &&
      snapshot.localViewport.height >= snapshot.localViewport.width,
    "The control case must retain a genuinely portrait available Stage surface",
  )
  for (const key of ["x", "y", "width", "height"]) {
    assert(
      Math.abs(snapshot.stage[key] - snapshot.viewport[key]) <= 1,
      `School Stage must fill its own available portrait viewport: ${key}`,
    )
  }
  assert(
    snapshot.viewport.y + snapshot.viewport.height <= snapshot.pad.y + 1,
    "Stage viewport must not overlap the external answer pad",
  )
  assert(
    snapshot.pad.x >= -1 &&
      snapshot.pad.y >= -1 &&
      snapshot.pad.x + snapshot.pad.width <= snapshot.screen.width + 1 &&
      snapshot.pad.y + snapshot.pad.height <= snapshot.screen.height + 1,
    "External native answer pad must remain inside the visible surface",
  )
}

export async function runPlayerPadCase(page, record, capture) {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.evaluate(async () => {
    const shell = document.getElementById("portrait-shell")

    if (!shell) {
      throw new Error("Portrait fixture shell is absent")
    }

    Object.assign(shell.style, {
      width: "100vw",
      height: "100vh",
      transform: "none",
      transformOrigin: "0 0",
    })
    await window.revealQA.load({
      theme: "school-files",
      version: "1.1.0",
      role: "player",
      scene: "voting-open",
      reduced: true,
    })
    await window.schoolPortraitQA.configurePlayerPad(true, true)
  })
  const before = await page.evaluate(observePlayerPadBoundary)
  record.observations.push({ checkpoint: "disabled-before-pointer", ...before })
  assertPlayerPadBoundary(before)
  await capture("disabled")
  const button = page.getByTestId("tadazz-pad-option-2")
  assert.equal(
    await page.locator('[data-testid^="tadazz-pad-option-"]').count(),
    4,
    "Keep four real native pad options",
  )
  assert.equal(
    await button.isDisabled(),
    true,
    "Disabled native pad state must remain effective",
  )
  const box = await button.boundingBox()
  assert(
    box && box.width > 0 && box.height > 0,
    "Disabled real button requires visible bounds",
  )
  const point = { x: box.x + box.width / 2, y: box.y + box.height / 2 }
  const hit = await page.evaluate(
    ({ x, y }) =>
      Boolean(
        document
          .elementFromPoint(x, y)
          ?.closest('[data-testid="tadazz-pad-option-2"]'),
      ),
    point,
  )
  assert(hit, "The Stage must not intercept the native pad pointer target")
  // A real pointer over the disabled control; no forced locator click or DOM click.
  await page.mouse.click(point.x, point.y)
  await page.evaluate(() => window.schoolPortraitQA.frame())
  const disabled = await page.evaluate(() =>
    window.schoolPortraitQA.inspectPlayerPad(),
  )
  record.observations.push({
    checkpoint: "disabled-after-pointer",
    fixture: disabled,
  })
  assert.deepEqual(disabled.actions, [], "Disabled native pad must not submit")
  await page.evaluate(() =>
    window.schoolPortraitQA.configurePlayerPad(true, false),
  )
  assert.equal(
    await button.isDisabled(),
    false,
    "Enabled native pad state must be restored through props",
  )
  await button.click()
  await page.evaluate(() => window.schoolPortraitQA.frame())
  const submitted = await page.evaluate(observePlayerPadBoundary)
  record.observations.push({
    checkpoint: "submitted-after-real-pointer",
    ...submitted,
  })
  assertPlayerPadBoundary(submitted)
  assert.equal(
    submitted.questionKey,
    before.questionKey,
    "Pad interaction must not replace the active question",
  )
  assert.deepEqual(
    submitted.fixture.actions,
    [{ kind: "submit", keys: [2] }],
    "Real pad single-answer callback must retain its original index",
  )
  assert.equal(submitted.fixture.submitted, true)
  assert.equal(
    await page.getByTestId("tadazz-answer-sent").isVisible(),
    true,
    "Keep the real native submitted-state component",
  )
  await capture("submitted")
  await page.evaluate(() =>
    window.schoolPortraitQA.configurePlayerPad(false, false),
  )
}
