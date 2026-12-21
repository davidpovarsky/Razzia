import assert from "node:assert/strict"
import fs from "node:fs"
import path from "node:path"
import { FULL_SHOW_META_V3 } from "../../src/mcp-app/contracts/full-show-frame.ts"
import {
  openWorkspacePanel,
  closeWorkspaceDrawers,
} from "./workspace-controls.mjs"

/** Read-only observation of real central AudioCuePlayer, native choreography and browser media. */
export async function verifyMcpRevealAudio({
  page,
  scenario,
  engine,
  theme,
  evidence,
  loadNativeChapter,
  readFrame,
  readRecord,
}) {
  const survey = process.env.TADAZZ_FULL_SHOW_AUDIO_MODE === "survey"
  const transport = process.env.TADAZZ_FULL_SHOW_AUDIO_TRANSPORT === "1"
  const reducedMotion =
    process.env.TADAZZ_FULL_SHOW_AUDIO_REDUCED_MOTION !== "0"
  const witness = {
    engine,
    theme,
    locale: "en",
    mode: survey ? "survey" : "quiz",
    transport,
    reducedMotion,
    check: "Original MCP result cue ownership and timing",
    status: "running",
    claim:
      "Original issuer/AppBridge/native stage and actual media; no mocked Audio, no live votes, no human-listening claim",
    checks: [],
  }
  const file = path.join(evidence, `${engine}-${theme}-reveal-audio.json`)
  const publish = () =>
    fs.writeFileSync(file, `${JSON.stringify(witness, null, 2)}\n`)
  const check = (name, passed, observed) => {
    witness.checks.push({ name, passed: Boolean(passed), observed })
    publish()
  }

  try {
    const before = await readRecord()
    scenario.selection.context.locale = "en"
    scenario.selection.context.reducedMotion = reducedMotion
    await page.emulateMedia({
      reducedMotion: reducedMotion ? "reduce" : "no-preference",
    })
    const voting = scenario.chapters.find(
      (c) => c.questionOrdinal === (survey ? 4 : 3) && c.kind === "voting",
    )
    assert(voting)
    await loadNativeChapter(voting)
    witness.actualFrameContext =
      readFrame()._meta[FULL_SHOW_META_V3].inventory.context
    check(
      "Real authored fixture has the expected question mode",
      readFrame()._meta[FULL_SHOW_META_V3].content.frame.question.mode ===
        (survey ? "survey" : "quiz"),
    )
    const iframe = page.frameLocator("iframe")
    const child = page.frames().find((f) => f.url().endsWith("/widget"))
    assert(child)
    await openWorkspacePanel(page, "display")
    await iframe.getByTestId("full-show-enable-audio").click()
    await closeWorkspaceDrawers(page)
    await child.waitForFunction(
      () =>
        window.__nativeAudio.some(
          (a) =>
            !a.paused &&
            a.volume > 0 &&
            a.readyState >= 2 &&
            a.currentTime > 0.15,
        ),
      undefined,
      { timeout: 12000 },
    )
    check("Explicit gesture starts real decoded voting audio", true)
    await child.evaluate(() => {
      const root = () =>
        document.querySelector('[data-testid="full-show-native-surface"]')
          ?.shadowRoot ?? document
      const clock = () => {
        const stage = root().querySelector("[data-full-show-chapter]")

        return {
          at: performance.now(),
          chapter: stage?.getAttribute("data-full-show-chapter"),
          elapsed: Number(stage?.getAttribute("data-playback-elapsed") ?? -1),
          paused: stage?.getAttribute("data-playback-paused"),
        }
      }
      const probe = {
        events: [],
        nativeCues: [],
        plays: [],
        mediaEvents: [],
        samples: [],
        done: false,
      }
      window.__mcpRevealAudio = probe
      window.addEventListener("tadazz:sfx", (event) => {
        const detail = event.detail ?? {}
        probe.events.push({
          ...clock(),
          name: detail.name ?? null,
          identity: detail.identity ?? null,
          url: detail.url ?? null,
          volume: detail.volume ?? null,
        })
      })
      root().addEventListener(
        "tadazz:cue",
        (event) => {
          probe.nativeCues.push({ ...clock(), ...event.detail })
        },
        true,
      )
      const tracked = []
      const observe = (element) => {
        if (tracked.includes(element)) {
          return tracked.indexOf(element)
        }

        const index = tracked.push(element) - 1
        for (const name of ["playing", "timeupdate", "ended", "pause"]) {
          element.addEventListener(name, () => {
            if (!probe.done) {
              probe.mediaEvents.push({
                ...clock(),
                event: name,
                index,
                src: element.currentSrc || element.getAttribute("src"),
                time: element.currentTime,
                volume: element.volume,
                readyState: element.readyState,
                loop: element.loop,
                paused: element.paused,
              })
            }
          })
        }

        return index
      }
      for (const element of window.__nativeAudio) {
        observe(element)
      }
      const playing = HTMLMediaElement.prototype.play
      HTMLMediaElement.prototype.play = function play(...args) {
        const index = observe(this)
        const attempt = {
          ...clock(),
          index,
          src: this.currentSrc || this.getAttribute("src"),
          time: this.currentTime,
          volume: this.volume,
          loop: this.loop,
          status: "pending",
        }
        probe.plays.push(attempt)
        const result = playing.apply(this, args)

        if (result?.then) {
          result.then(
            () => {
              attempt.status = "resolved"
              attempt.resolvedAt = performance.now()
              attempt.readyState = this.readyState
              attempt.timeAfter = this.currentTime
            },
            (error) => {
              attempt.status = "rejected"
              attempt.error = error?.name ?? String(error)
            },
          )
        }

        return result
      }
      let previous = ""
      const sample = () => {
        if (probe.done) {
          return
        }

        const state = clock()

        if (state.chapter?.endsWith(":results")) {
          const media = tracked
            .map((element, index) => ({
              index,
              src: element.currentSrc || element.getAttribute("src"),
              time: element.currentTime,
              volume: element.volume,
              readyState: element.readyState,
              paused: element.paused,
              ended: element.ended,
              loop: element.loop,
              duration: Number.isFinite(element.duration)
                ? element.duration
                : null,
            }))
            .filter(
              (a) =>
                a.src &&
                !a.paused &&
                !a.ended &&
                a.volume > 0 &&
                a.readyState >= 2 &&
                a.time > 0.01,
            )
          const signature = JSON.stringify({
            elapsed: state.elapsed,
            media: media.map((a) => [a.index, a.src, a.volume, a.paused]),
          })

          if (signature !== previous) {
            probe.samples.push({ ...state, media })
            previous = signature
          }

          if (state.elapsed >= 4200) {
            probe.done = true

            return
          }
        }

        requestAnimationFrame(sample)
      }
      sample()
    })
    await iframe.getByTestId("tadazz-card-0").click()
    await iframe
      .locator(
        '[data-testid="full-show-demo-controls"][data-demo-selected-index="0"]',
      )
      .waitFor()
    await iframe.getByTestId("full-show-demo-reveal").click()

    if (transport) {
      await child.waitForFunction(
        () =>
          window.__mcpRevealAudio.samples.some(
            (sample) => sample.elapsed >= 400,
          ),
        undefined,
        { timeout: 10000 },
      )
      await iframe.getByTestId("full-show-pause").click()
      await iframe.locator('[data-playback-paused="true"]').waitFor()
      const readPaused = () =>
        child.evaluate(() => {
          const scope = document.querySelector(
            '[data-testid="full-show-native-surface"]',
          ).shadowRoot
          const stage = scope.querySelector("[data-full-show-chapter]")

          return {
            elapsed: Number(stage.getAttribute("data-playback-elapsed")),
            at: performance.now(),
            paused: stage.getAttribute("data-playback-paused"),
            correctCues: window.__mcpRevealAudio.events.filter(
              (event) => event.name === "top-pick-reveal",
            ),
            media: window.__nativeAudio.map((element) => ({
              paused: element.paused,
              time: element.currentTime,
              volume: element.volume,
              src: element.currentSrc || element.src,
            })),
          }
        })
      const paused = await readPaused()
      check(
        "Real Pause is acknowledged before the correctness boundary",
        paused.elapsed < 3000 && paused.paused === "true",
        paused,
      )
      await page.waitForTimeout(3250)
      const held = await readPaused()
      witness.pause = { paused, held }
      check(
        "Paused shared clock stays frozen without a correctness cue",
        held.elapsed === paused.elapsed && held.correctCues.length === 0,
        {
          paused: paused.elapsed,
          held: held.elapsed,
          wallMs: held.at - paused.at,
          correctCues: held.correctCues,
        },
      )
      check(
        "Pause holds actual media position",
        held.media.every(
          (element, index) =>
            element.paused &&
            Math.abs(
              element.time - (paused.media[index]?.time ?? element.time),
            ) < 0.08,
        ),
        held.media,
      )
      await iframe.getByTestId("full-show-pause").click()
      await iframe.locator('[data-playback-paused="false"]').waitFor()
    }

    await child.waitForFunction(
      () => window.__mcpRevealAudio?.done,
      undefined,
      { timeout: 20000 },
    )
    const observed = await child.evaluate(() => window.__mcpRevealAudio)
    witness.observed = observed
    const result = readFrame()._meta[FULL_SHOW_META_V3]
    witness.projectedAudio = result.presentation.audio
    const resultEvents = observed.events.filter((e) =>
      e.chapter?.endsWith(":results"),
    )
    witness.resultEvents = resultEvents
    const overlaps = []
    for (const sample of observed.samples) {
      const grouped = new Map()
      for (const media of sample.media) {
        const group = grouped.get(media.src) ?? []
        group.push(media)
        grouped.set(media.src, group)
      }
      for (const [url, elements] of grouped) {
        if (elements.length > 1) {
          overlaps.push({ elapsed: sample.elapsed, url, elements })
        }
      }
    }
    witness.overlaps = overlaps
    const effects = observed.mediaEvents.filter(
      (e) =>
        e.chapter?.endsWith(":results") &&
        e.event === "timeupdate" &&
        !e.loop &&
        e.volume > 0 &&
        e.readyState >= 2 &&
        e.time > 0.03,
    )
    witness.advancingResultEffects = effects
    check(
      "Original result phase reaches measured shared-clock boundary",
      observed.samples.some((s) => s.elapsed >= 4200),
    )
    check(
      "At least one native result effect actually decodes and advances",
      effects.length > 0,
      {
        indices: [...new Set(effects.map((e) => e.index))],
        urls: [...new Set(effects.map((e) => e.src))],
      },
    )
    const nativeResults = observed.nativeCues.filter((event) =>
      event.chapter?.endsWith(":results"),
    )
    witness.nativeResultCues = nativeResults
    const nativeCorrect = nativeResults.filter(
      (event) => event.name === "top-pick-reveal",
    )
    check(
      survey
        ? "Native survey never emits a correctness milestone"
        : "Native choreography emits its correctness milestone after 3 seconds",
      survey
        ? nativeCorrect.length === 0
        : nativeCorrect.length === 1 &&
            nativeCorrect.every((event) => event.elapsed >= 3000),
      nativeCorrect,
    )
    const correctEvents = resultEvents.filter(
      (e) => e.name === "top-pick-reveal",
    )
    check(
      survey
        ? "Survey has no correctness sound event"
        : "Correctness cue is emitted only after the 3-second embargo",
      survey
        ? correctEvents.length === 0
        : correctEvents.length === 1 &&
            correctEvents.every((e) => e.elapsed >= 3000),
      correctEvents,
    )
    const correctUrl = new URL(
      result.presentation.audio.effects["top-pick-reveal"].url,
      "https://tadazz.com",
    ).href
    const normalize = (url) =>
      url ? new URL(url, "https://tadazz.com").href : ""
    const correctPlays = observed.plays.filter(
      (play) => normalize(play.src) === correctUrl,
    )
    const correctMedia = effects.filter(
      (event) => normalize(event.src) === correctUrl,
    )
    check(
      survey
        ? "Survey never plays the correctness recording"
        : "Exact projected correctness recording decodes and advances after its native cue",
      survey
        ? correctPlays.length === 0 && correctMedia.length === 0
        : correctPlays.length <= 1 &&
            correctPlays.every(
              (play) => play.status === "resolved" && play.elapsed >= 3000,
            ) &&
            correctMedia.some((event) => !event.paused) &&
            correctMedia.every((event) => event.elapsed >= 3000) &&
            new Set(correctMedia.map((event) => event.index)).size === 1,
      { correctUrl, plays: correctPlays, media: correctMedia },
    )
    check(
      "Original choreography owns result effects without a competing phase fallback",
      resultEvents.every((event) => event.name !== "phase-revealResults"),
      resultEvents,
    )
    check(
      "No simultaneous advancing copies of the same result recording",
      overlaps.length === 0,
      overlaps.slice(0, 8),
    )
    check(
      "Native percentage reveal cue occurs exactly once per result",
      resultEvents.filter((e) => e.name === "survey-reveal").length === 1,
      resultEvents.filter((e) => e.name === "survey-reveal"),
    )

    if (transport && !survey) {
      const replayAt = await child.evaluate(() => {
        window.__mcpRevealAudio.done = false

        return performance.now()
      })
      await iframe.getByTestId("full-show-replay").click()
      await iframe
        .locator(
          '[data-testid="full-show-demo-controls"][data-demo-selected-index=""]',
        )
        .waitFor()
      await page.waitForTimeout(1000)
      const early = await child.evaluate((at) => {
        const scope = document.querySelector(
          '[data-testid="full-show-native-surface"]',
        ).shadowRoot
        const stage = scope.querySelector("[data-full-show-chapter]")

        return {
          elapsed: Number(stage.getAttribute("data-playback-elapsed")),
          events: window.__mcpRevealAudio.events.filter(
            (event) => event.at >= at && event.name === "top-pick-reveal",
          ),
          media: window.__nativeAudio.map((element) => ({
            src: element.currentSrc || element.src,
            paused: element.paused,
            time: element.currentTime,
            volume: element.volume,
          })),
        }
      }, replayAt)
      check(
        "Replay clears the old correctness cue before the new milestone",
        early.elapsed < 3000 &&
          early.events.length === 0 &&
          early.media.every(
            (element) =>
              normalize(element.src) !== correctUrl || element.paused,
          ),
        early,
      )
      // Replay intentionally returns to the question. Use the original voting
      // controls again; waiting for results without choosing would test nothing.
      await iframe.locator('[data-full-show-chapter$=":voting"]').waitFor()
      await iframe.getByTestId("tadazz-card-0").click()
      await iframe
        .locator(
          '[data-testid="full-show-demo-controls"][data-demo-selected-index="0"]',
        )
        .waitFor()
      await iframe.getByTestId("full-show-demo-reveal").click()
      await child.waitForFunction(
        ({ at, url }) =>
          window.__mcpRevealAudio.mediaEvents.some(
            (event) =>
              event.at >= at &&
              event.src === url &&
              event.event === "timeupdate" &&
              event.time > 0.03 &&
              event.volume > 0 &&
              event.readyState >= 2,
          ),
        { at: replayAt, url: correctUrl },
        { timeout: 20000 },
      )
      const replay = await child.evaluate(
        (at) => ({
          events: window.__mcpRevealAudio.events.filter(
            (event) => event.at >= at,
          ),
          plays: window.__mcpRevealAudio.plays.filter(
            (event) => event.at >= at,
          ),
          media: window.__mcpRevealAudio.mediaEvents.filter(
            (event) => event.at >= at && event.event === "timeupdate",
          ),
        }),
        replayAt,
      )
      witness.replay = { early, ...replay }
      const replayCorrect = replay.events.filter(
        (event) => event.name === "top-pick-reveal",
      )
      check(
        "Replay emits a fresh correctness identity only after 3 seconds",
        replayCorrect.length === 1 &&
          replayCorrect[0].elapsed >= 3000 &&
          replayCorrect[0].identity !== correctEvents[0]?.identity,
        replayCorrect,
      )
      check(
        "Replay uses the same central player to decode the correct recording",
        replay.media.some(
          (event) =>
            normalize(event.src) === correctUrl &&
            event.elapsed >= 3000 &&
            event.time > 0.03 &&
            event.volume > 0 &&
            event.readyState >= 2,
        ),
        replay.media.filter((event) => normalize(event.src) === correctUrl),
      )
    }

    await iframe.locator(".widget-native-stage").screenshot({
      path: path.join(evidence, `${engine}-${theme}-reveal-audio.png`),
      animations: "allow",
    })
    const after = await readRecord()
    check(
      "Audio observation preserves authored content and revision",
      before.revision === after.revision &&
        before.authoredShowJson === after.authoredShowJson,
    )
    await page.evaluate(() => window.__host.toolChange())
    await child.waitForFunction(
      () =>
        window.__nativeAudio.every((a) => a.paused && !a.getAttribute("src")),
      undefined,
      { timeout: 10000 },
    )
    check("Actual host teardown cancels every old audio source", true)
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
      const child = page.frames().find((f) => f.url().endsWith("/widget"))

      if (child) {
        witness.lastObserved = await child.evaluate(
          () => window.__mcpRevealAudio ?? null,
        )
      }
    } catch {
      // Preserve the original failure if diagnostic capture also fails.
    }

    publish()
    throw error
  }
}
