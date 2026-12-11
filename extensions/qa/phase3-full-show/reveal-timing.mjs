import assert from "node:assert/strict"
import fs from "node:fs"
import path from "node:path"
import { FULL_SHOW_META_V3 } from "../../src/mcp-app/contracts/full-show-frame.ts"
import {
  openWorkspacePanel,
  closeWorkspaceDrawers,
} from "./workspace-controls.mjs"

/** Uses real issuer projections and original Try-a-Round controls. No invented votes. */
export async function verifyRevealTiming({
  page,
  scenario,
  engine,
  theme,
  evidence,
  loadNativeChapter,
  readFrame,
  readRecord,
}) {
  const witness = {
    engine,
    theme,
    check: "Original iframe Try-a-Round reveal embargo, pause and replay",
    status: "running",
    claim:
      "Real issuer/MCP/AppBridge native iframe with zero-vote preview frames; does not claim nonzero result ramp or live votes",
    surfaces: [],
    checks: [],
  }
  const destination = path.join(
    evidence,
    `${engine}-${theme}-reveal-timing.json`,
  )
  const publish = () =>
    fs.writeFileSync(destination, `${JSON.stringify(witness, null, 2)}\n`)
  const check = (name, passed, observed) => {
    witness.checks.push({ name, passed: Boolean(passed), observed })
    publish()
  }
  const iframe = page.frameLocator("iframe")
  const chapter = (kind, ordinal = 3) =>
    scenario.chapters.find(
      (c) => c.questionOrdinal === ordinal && c.kind === kind,
    )
  const frameChild = () =>
    page.frames().find((f) => f.url().endsWith("/widget"))
  const snapshot = () => frameChild().evaluate(() => window.__revealSnapshot())
  const clickPlayback = async (requestLabel) => {
    await frameChild().evaluate((label) => {
      const scope =
        document.querySelector('[data-testid="full-show-native-surface"]')
          ?.shadowRoot ?? document
      const stage = scope.querySelector("[data-full-show-chapter]")
      const button =
        document.querySelector('[data-testid="full-show-pause"]') ??
        scope.querySelector('[data-testid="full-show-pause"]')
      window.__pauseCurrentRequest = label
      window.__pauseProbeEvents.push({
        event: "requested",
        label,
        at: performance.now(),
        elapsed: Number(stage?.getAttribute("data-playback-elapsed") ?? -1),
        disabled: button?.disabled ?? null,
      })
    }, requestLabel)
    await iframe.getByTestId("full-show-pause").click()
    await frameChild().evaluate(() => {
      const scope =
        document.querySelector('[data-testid="full-show-native-surface"]')
          ?.shadowRoot ?? document
      const stage = scope.querySelector("[data-full-show-chapter]")
      window.__pauseProbeEvents.push({
        event: "click-resolved",
        label: window.__pauseCurrentRequest,
        at: performance.now(),
        elapsed: Number(stage?.getAttribute("data-playback-elapsed") ?? -1),
        paused: stage?.getAttribute("data-playback-paused"),
      })
    })
  }
  const waitElapsed = async (ms) =>
    await frameChild().waitForFunction(
      (target) => {
        const s = window.__revealSnapshot()

        return s.phase === "results" && s.elapsed >= target
      },
      ms,
      { timeout: 10000 },
    )
  const startProbe = async () => {
    await frameChild().evaluate(() => {
      const root = () =>
        document.querySelector('[data-testid="full-show-native-surface"]')
          ?.shadowRoot ?? document
      window.__revealSamples = []
      window.__pauseProbeEvents = []
      const recordControlEvent = (event) => {
        if (
          !event
            .composedPath()
            .some(
              (node) =>
                node instanceof Element &&
                node.getAttribute("data-testid") === "full-show-pause",
            )
        ) {
          return
        }

        const stage = root().querySelector("[data-full-show-chapter]")
        window.__pauseProbeEvents.push({
          event: event.type,
          label: window.__pauseCurrentRequest ?? null,
          at: performance.now(),
          elapsed: Number(stage?.getAttribute("data-playback-elapsed") ?? -1),
          paused: stage?.getAttribute("data-playback-paused"),
          trusted: event.isTrusted,
        })
      }
      document.addEventListener("pointerdown", recordControlEvent, true)
      document.addEventListener("click", recordControlEvent, true)
      window.__revealSnapshot = () => {
        const scope = root(),
          stage = scope.querySelector("[data-full-show-chapter]")
        const textAnswers = [
          ...scope.querySelectorAll('[data-testid^="native-razzia-answer-"]'),
        ]
        const photoCards = [
          ...scope.querySelectorAll('[data-testid^="photo-card-choice-"]'),
        ]

        return {
          at: performance.now(),
          chapter: stage?.getAttribute("data-full-show-chapter"),
          elapsed: Number(stage?.getAttribute("data-playback-elapsed") ?? -1),
          paused: stage?.getAttribute("data-playback-paused"),
          phase:
            scope
              .querySelector('[data-testid="native-razzia-preview-v2"]')
              ?.getAttribute("data-phase") ??
            scope
              .querySelector("[data-v4-scene]")
              ?.getAttribute("data-v4-scene"),
          toolbar:
            document
              .querySelector('[data-testid="full-show-demo-result"]')
              ?.getAttribute("data-demo-result") ??
            scope
              .querySelector('[data-testid="full-show-demo-result"]')
              ?.getAttribute("data-demo-result") ??
            null,
          selected:
            document
              .querySelector('[data-testid="full-show-demo-controls"]')
              ?.getAttribute("data-demo-selected-index") ??
            scope
              .querySelector('[data-testid="full-show-demo-controls"]')
              ?.getAttribute("data-demo-selected-index"),
          colors: textAnswers.map((e) => getComputedStyle(e).backgroundColor),
          textPercentages: textAnswers.map(
            (e) => e.textContent.match(/\d+(?:\.\d+)?%/g) ?? [],
          ),
          textIcons: textAnswers.map((e, index) => ({
            index,
            checks: e.querySelectorAll("svg.lucide-check").length,
            crosses: e.querySelectorAll("svg.lucide-x").length,
          })),
          photoPercentages: [
            ...scope.querySelectorAll('[data-testid^="photo-card-overlay-"]'),
          ].map((e) => e.textContent.trim()),
          photoBars: [
            ...scope.querySelectorAll('[data-testid^="photo-card-bar-"]'),
          ].map((e) => e.style.width),
          leaders: [
            ...scope.querySelectorAll('[data-testid="card-winner-badge"]'),
          ].map((e) => e.textContent.trim()),
          photoImages: photoCards.flatMap((e) =>
            [...e.querySelectorAll("img")].map((i) => ({
              src: i.getAttribute("src"),
              decoded: i.complete && i.naturalWidth > 0,
            })),
          ),
          nativeVerdicts: [
            ...scope.querySelectorAll(
              '[data-correct="true"],[data-correct="false"],[data-testid*="correct"]',
            ),
          ].map((e) => ({
            testId: e.getAttribute("data-testid"),
            answerIndex: e.getAttribute("data-answer-index"),
            correct: e.getAttribute("data-correct"),
            text: e.textContent.trim(),
          })),
        }
      }
      window.__revealProbeRunning = true
      let previous = ""
      const observe = () => {
        if (!window.__revealProbeRunning) {
          return
        }

        const sample = window.__revealSnapshot()
        const signature = JSON.stringify({ ...sample, at: 0 })

        if (signature !== previous) {
          window.__revealSamples.push(sample)
          previous = signature
        }

        requestAnimationFrame(observe)
      }
      observe()
    })
  }

  try {
    scenario.selection.context.locale = "en"
    for (const surface of ["text", "mixed-images", "survey-images"]) {
      const ordinal = surface === "survey-images" ? 4 : 3
      await loadNativeChapter(chapter("answerCards", ordinal))

      if (surface !== "text") {
        const prior = await readRecord()
        await openWorkspacePanel(page, "edit")
        const details = iframe.locator(".widget-editor details")

        if (!(await details.evaluate((e) => e.open))) {
          await details.locator("summary").click()
        }

        await iframe.getByTestId("full-show-load-assets").click()
        const first = iframe.getByTestId("full-show-picture-1")
        await first.waitFor()
        const values = await first
          .locator("option")
          .evaluateAll((nodes) => nodes.map((n) => n.value).filter(Boolean))
        assert(
          values.length >= 2,
          "Original semantic asset selector must offer pictures",
        )
        await first.selectOption(values[0])
        await iframe.getByTestId("full-show-picture-2").selectOption(values[1])
        await iframe.getByTestId("full-show-apply-pictures").click()
        await iframe
          .getByTestId("full-show-revision")
          .filter({
            hasText: new RegExp(`^Revision ${prior.revision + 1}$`),
          })
          .waitFor()
        await closeWorkspaceDrawers(page)
        const after = await readRecord()
        check(
          `${surface}: real semantic edit saves exactly one revision`,
          after.revision === prior.revision + 1,
          { before: prior.revision, after: after.revision },
        )
        await iframe.getByTestId("photo-card-choice-1").waitFor()
      }

      const recordBefore = await readRecord()
      const beforeCalls = await page.evaluate(() => window.__host.calls())
      const choice = iframe.getByTestId(
        surface === "text" ? "native-razzia-answer-1" : "photo-card-choice-1",
      )
      await choice.focus()
      await choice.press("Enter")
      await iframe
        .locator(
          '[data-testid="full-show-demo-controls"][data-demo-selected-index="1"]',
        )
        .waitFor()
      check(
        `${surface}: choosing answer is local`,
        JSON.stringify(await page.evaluate(() => window.__host.calls())) ===
          JSON.stringify(beforeCalls),
      )
      await startProbe()
      const before = await snapshot()

      if (before.paused === "true") {
        await clickPlayback("ensure-running-before-reveal")
      }

      await iframe.getByTestId("full-show-demo-reveal").click()
      await iframe
        .locator(`[data-full-show-chapter="${chapter("results", ordinal).id}"]`)
        .waitFor()
      const alreadyPaused = await frameChild().evaluate(() => {
        const scope =
          document.querySelector('[data-testid="full-show-native-surface"]')
            ?.shadowRoot ?? document

        return (
          scope
            .querySelector("[data-full-show-chapter]")
            ?.getAttribute("data-playback-paused") === "true"
        )
      })

      if (!alreadyPaused) {
        await clickPlayback("embargo-pause")
      }

      const pausedStart = await snapshot()
      const first = await frameChild().evaluate(() =>
        window.__revealSamples.find((sample) => sample.phase === "results"),
      )
      assert(first, "Original result frame must have been sampled before pause")
      const raw = readFrame()._meta[FULL_SHOW_META_V3]
      assert.equal(raw.content.kind, "question")
      const chosen = raw.content.frame.results.find(
        (r) => r.answerId === raw.content.frame.choices[1].id,
      )
      const expected = (() => {
        if (raw.content.frame.question.mode === "survey") {
          return "survey"
        }

        if (chosen?.correct === true) {
          return "correct"
        }

        if (chosen?.correct === false) {
          return "incorrect"
        }

        return "survey"
      })()
      await page.waitForTimeout(3250)
      const pausedEnd = await snapshot()
      const report = {
        surface,
        selectedIndex: 1,
        expectedVerdict: expected,
        first,
        pausedStart,
        pausedEnd,
        hostFrame: {
          mode: raw.content.frame.question.mode,
          results: raw.content.frame.results,
          theme: raw.theme,
        },
        samples: [],
      }
      witness.surfaces.push(report)
      publish()
      check(
        `${surface}: projection keeps actual zero-vote preview data`,
        raw.content.frame.results.every(
          (r) => r.count === 0 && r.percent === 0,
        ),
      )
      check(
        `${surface}: reached results before correctness deadline`,
        pausedStart.elapsed >= 0 && pausedStart.elapsed < 3000,
        pausedStart.elapsed,
      )
      check(
        `${surface}: toolbar hides verdict during embargo`,
        first.toolbar === null && pausedStart.toolbar === null,
        { first: first.toolbar, paused: pausedStart.toolbar },
      )
      check(
        `${surface}: no text correct or incorrect colors during embargo`,
        !first.colors
          .concat(pausedStart.colors)
          .some((c) => ["rgb(5, 150, 105)", "rgb(185, 28, 28)"].includes(c)),
        first.colors,
      )
      check(
        `${surface}: pause freezes authoritative elapsed`,
        Math.abs(pausedEnd.elapsed - pausedStart.elapsed) <= 50,
        { start: pausedStart.elapsed, end: pausedEnd.elapsed },
      )
      check(
        `${surface}: paused hold never discloses verdict`,
        pausedEnd.toolbar === null &&
          !pausedEnd.colors.some((c) =>
            ["rgb(5, 150, 105)", "rgb(185, 28, 28)"].includes(c),
          ),
        { toolbar: pausedEnd.toolbar, colors: pausedEnd.colors },
      )
      check(
        `${surface}: quiz has no Audience Favourite badge`,
        first.leaders.length === 0 && pausedEnd.leaders.length === 0,
      )
      await iframe.locator(".widget-native-stage").screenshot({
        path: path.join(
          evidence,
          `${engine}-${theme}-${surface}-embargo-paused.png`,
        ),
        animations: "allow",
      })
      await clickPlayback("resume-after-hold")
      await waitElapsed(3100)
      await clickPlayback("freeze-after-reveal")
      const revealed = await snapshot()
      report.revealed = revealed
      check(
        `${surface}: toolbar reveals correct stored verdict after 3 seconds`,
        revealed.elapsed >= 3000 && revealed.toolbar === expected,
        { elapsed: revealed.elapsed, toolbar: revealed.toolbar, expected },
      )

      if (surface === "text") {
        check(
          `${surface}: native text verdict becomes visible`,
          revealed.colors.some((c) => c === "rgb(5, 150, 105)"),
          revealed.colors,
        )
      } else {
        check(
          `${surface}: original mixed images decode`,
          revealed.photoImages.length === 2 &&
            revealed.photoImages.every((i) => i.decoded),
          revealed.photoImages,
        )
        const correctIndices = raw.content.frame.choices.flatMap(
          (answerChoice, index) =>
            raw.content.frame.results.find(
              (r) => r.answerId === answerChoice.id,
            )?.correct === true
              ? [String(index)]
              : [],
        )

        if (raw.content.frame.question.mode === "quiz") {
          check(
            `${
              surface
            }: native image cards reveal stored correctness after 3 seconds`,
            correctIndices.length > 0 &&
              correctIndices.every((index) =>
                revealed.nativeVerdicts.some(
                  (v) => v.answerIndex === index && v.correct === "true",
                ),
              ),
            { expected: correctIndices, actual: revealed.nativeVerdicts },
          )
        } else {
          check(
            `${
              surface
            }: actual authored survey never declares a correct answer`,
            correctIndices.length === 0 &&
              revealed.nativeVerdicts.length === 0 &&
              revealed.toolbar === "survey",
            {
              actual: revealed.nativeVerdicts,
              toolbar: revealed.toolbar,
              results: raw.content.frame.results,
            },
          )
        }
      }

      await iframe.locator(".widget-native-stage").screenshot({
        path: path.join(evidence, `${engine}-${theme}-${surface}-revealed.png`),
        animations: "allow",
      })
      await iframe.getByTestId("full-show-replay").click()
      await iframe
        .locator(
          '[data-testid="full-show-demo-controls"][data-demo-selected-index=""]',
        )
        .waitFor()
      report.replayed = await snapshot()
      check(
        `${surface}: Replay clears selected verdict and old correctness`,
        report.replayed.toolbar === null &&
          !report.replayed.colors.some((c) =>
            ["rgb(5, 150, 105)", "rgb(185, 28, 28)"].includes(c),
          ),
        report.replayed,
      )
      await frameChild().evaluate(() => {
        window.__revealProbeRunning = false
      })
      report.samples = await frameChild().evaluate(() => window.__revealSamples)
      report.controlEvents = await frameChild().evaluate(
        () => window.__pauseProbeEvents,
      )
      const early = report.samples.filter(
        (s) => s.phase === "results" && s.elapsed >= 0 && s.elapsed < 3000,
      )
      check(
        `${surface}: all sampled early frames preserve the embargo`,
        early.length > 0 &&
          early.every(
            (s) =>
              s.toolbar === null &&
              !s.colors.some((c) =>
                ["rgb(5, 150, 105)", "rgb(185, 28, 28)"].includes(c),
              ) &&
              s.nativeVerdicts.length === 0,
          ),
        {
          samples: early.length,
          violations: early
            .filter(
              (s) =>
                s.toolbar !== null ||
                s.nativeVerdicts.length > 0 ||
                s.colors.some((c) =>
                  ["rgb(5, 150, 105)", "rgb(185, 28, 28)"].includes(c),
                ),
            )
            .map((s) => ({
              elapsed: s.elapsed,
              toolbar: s.toolbar,
              colors: s.colors,
              nativeVerdicts: s.nativeVerdicts,
            })),
        },
      )
      const recordAfter = await readRecord()
      check(
        `${surface}: reveal and replay preserve authored data and revision`,
        recordAfter.revision === recordBefore.revision &&
          recordAfter.authoredShowJson === recordBefore.authoredShowJson,
      )
      publish()
    }
    witness.status = witness.checks.every((c) => c.passed) ? "PASS" : "FAIL"
    publish()
    assert.equal(
      witness.status,
      "PASS",
      JSON.stringify(witness.checks.filter((c) => !c.passed)),
    )

    return witness
  } catch (error) {
    witness.status = "FAIL"
    witness.error = String(error.stack ?? error)

    try {
      const child = frameChild()

      if (child) {
        witness.lastSamples = await child.evaluate(
          () => window.__revealSamples ?? [],
        )
      }
    } catch {
      // Preserve the original failure if diagnostic capture also fails.
    }

    publish()

    try {
      await page.screenshot({
        path: path.join(evidence, `${engine}-${theme}-reveal-failure.png`),
        fullPage: true,
      })
    } catch {
      // Preserve the original failure if diagnostic capture also fails.
    }

    throw error
  }
}
