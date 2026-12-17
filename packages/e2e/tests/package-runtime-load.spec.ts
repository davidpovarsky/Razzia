/* oxlint-disable no-await-in-loop -- Bound concurrency and measure ordered server transitions under load. */
import { test, expect, type Page } from "@playwright/test"
import {
  installRuntimeFixture,
  joinIdleRuntimePlayer,
} from "../utils/package-install"

import { expectRuntimeLobby } from "../utils/package-lobby"

async function waitForPhase(page: Page, phase: string) {
  await expect(
    page.frameLocator("[data-testid=package-runtime-frame]").locator("main"),
  ).toHaveAttribute("data-phase", phase)
}

test("concurrent package displays keep authoritative pause, results and reconnect", async ({
  page,
  request,
  browser,
  browserName,
}, info) => {
  test.setTimeout(420_000)
  const style = `${browserName}-load-${Date.now()}`
  const installed = await installRuntimeFixture(request, style, {
    project: browserName,
  })
  await page.addInitScript((token) => {
    if (
      window !== window.top ||
      window.location.origin !== "http://127.0.0.1:3190"
    ) {
      return
    }

    localStorage.setItem("token", token)
  }, installed.token)
  await page.goto(`/party/manager/${installed.gameId}`)
  await page.getByTestId("platform-opening-start").click()
  await page.getByTestId("platform-opening-skip").click()
  await expectRuntimeLobby(page, installed.inviteCode, {
    kind: "sandbox",
    layout: style,
  })
  // Forty real Chromium clients qualify fanout. Forty WPE tabs exceed this
  // shared host's 8 GiB cap even at 400x300; retain that failed capacity probe
  // in evidence and qualify twenty WebKit clients at full 800x600 instead.
  const target = browserName === "webkit" ? 20 : 40
  const viewport = { width: 800, height: 600 }
  const viewers = await browser.newContext({
    ignoreHTTPSErrors: true,
    viewport,
    reducedMotion: "reduce",
  })
  const displays: Page[] = []
  const loadMs: number[] = []
  const failures: unknown[] = []
  let participant:
    Awaited<ReturnType<typeof joinIdleRuntimePlayer>> | undefined = undefined

  try {
    participant = await joinIdleRuntimePlayer(browser, installed.inviteCode, {
      gameId: installed.gameId,
      layout: style,
    })
    await expect(page.getByTestId("host-connected-counter")).toHaveText("1 / 1")

    // Limit cold starts in WebKit while retaining every active display.
    const batchSize = browserName === "webkit" ? 2 : 4
    for (let batch = 0; batch < target / batchSize; batch += 1) {
      const batchFailures: unknown[] = []
      await Promise.allSettled(
        Array.from({ length: batchSize }, async () => {
          try {
            const display = await viewers.newPage()
            displays.push(display)
            const started = Date.now()
            await display.goto(`/display/${installed.gameId}`)
            await expectRuntimeLobby(display, installed.inviteCode, {
              kind: "sandbox",
              layout: style,
            })
            loadMs.push(Date.now() - started)
          } catch (error) {
            batchFailures.push(error)
            throw error
          }
        }),
      )

      if (batchFailures.length > 0) {
        failures.push(...batchFailures.slice(1))
        throw batchFailures[0]
      }
    }
    expect(displays).toHaveLength(target)
    expect(viewers.pages()).toHaveLength(target)
    const health = await Promise.all(
      [page, ...displays].map((surface) =>
        surface.evaluate(() => ({
          visibility: document.visibilityState,
          failure:
            document
              .querySelector("[data-runtime-error]")
              ?.getAttribute("data-runtime-error") ?? null,
        })),
      ),
    )
    await info.attach("runtime-pre-start-health", {
      body: JSON.stringify(health),
      contentType: "application/json",
    })
    expect(health.map((surface) => surface.failure)).toEqual(
      Array.from({ length: target + 1 }, () => null),
    )
    await page.bringToFront()
    await page.getByRole("button", { name: "Start", exact: true }).click()
    await expect(page.getByTestId("tadazz-show")).toHaveAttribute(
      "data-voting-open",
      "true",
      { timeout: 40_000 },
    )
    await page.getByTestId("host-pause-resume-btn").click()
    await Promise.all(
      displays.map(async (display) => {
        await expect(display.getByTestId("tadazz-show")).toHaveAttribute(
          "data-game-paused",
          "true",
        )
        await expect(
          display.frameLocator("iframe").locator("main"),
        ).toHaveAttribute("data-theme-layout", style)
        await waitForPhase(display, "voting")
        await expect(
          display.frameLocator("iframe").locator(".answers img"),
        ).toHaveCount(5)
      }),
    )
    const paused = await Promise.all(
      displays.map((display) =>
        display.frameLocator("iframe").locator("aside strong").innerText(),
      ),
    )
    expect(new Set(paused).size).toBe(1)
    await page.waitForTimeout(10_000)
    expect(
      await Promise.all(
        displays.map((display) =>
          display.frameLocator("iframe").locator("aside strong").innerText(),
        ),
      ),
    ).toEqual(paused)
    await page.getByTestId("host-pause-resume-btn").click()
    const transitionStarted = Date.now()
    await page.getByTestId("host-end-timer-btn").click()
    await Promise.all(
      displays.map((display) => waitForPhase(display, "results")),
    )
    const resultFanoutMs = Date.now() - transitionStarted
    await Promise.all(
      displays.map(async (display) => {
        await expect(
          display.frameLocator("iframe").getByRole("meter"),
        ).toHaveText(["0%", "0%", "0%", "0%", "0%"])
        await expect(
          display.getByTestId("package-runtime-fallback"),
        ).toHaveCount(0)
      }),
    )
    const first = displays.at(0)

    if (!first) {
      throw new Error("No display")
    }

    await first.reload()
    // A document load does not establish that the socket has rejoined the room.
    await expect(first.getByTestId("tadazz-show")).toHaveAttribute(
      "data-show-scene",
      "results",
    )
    await expect(first.getByTestId("package-runtime-frame")).toBeVisible()
    await waitForPhase(first, "results")
    await expect(first.getByTestId("package-runtime-fallback")).toHaveCount(0)
    await expect(first.frameLocator("iframe").getByRole("meter")).toHaveText([
      "0%",
      "0%",
      "0%",
      "0%",
      "0%",
    ])
    await first.screenshot({
      path: info.outputPath("concurrent-live-displays.png"),
    })
    const sorted = loadMs.toSorted((a, b) => a - b)
    const metrics = {
      browserName,
      simultaneousDisplays: target,
      viewport,
      pausedSoakMs: 10_000,
      successfulDisplays: loadMs.length,
      failures: 0,
      loadMilestone: "governed lobby and actual room PIN before Start",
      loadP50Ms: sorted[Math.ceil(target * 0.5) - 1],
      loadP95Ms: sorted[Math.ceil(target * 0.95) - 1],
      resultFanoutMs,
      scope:
        "One browser, real display pages and sandbox renderers; synthetic content, no physical devices/PSTN or 400-client claim. Forty WebKit tabs exceed this host's tested 8 GiB budget.",
    }
    await info.attach("runtime-load-metrics", {
      body: JSON.stringify(metrics, null, 2),
      contentType: "application/json",
    })
  } catch (error) {
    failures.unshift(error)

    try {
      const states = await Promise.all(
        [page, ...displays].map(async (surface) =>
          surface
            .evaluate(() => ({
              visible: document.visibilityState,
              focused: document.hasFocus(),
              failure:
                document
                  .querySelector("[data-runtime-error]")
                  ?.getAttribute("data-runtime-error") ?? null,
              connection:
                document
                  .querySelector("[data-runtime-connection]")
                  ?.getAttribute("data-runtime-connection") ?? null,
              phase:
                document
                  .querySelector("[data-testid=tadazz-show]")
                  ?.getAttribute("data-show-scene") ?? null,
              frames: document.querySelectorAll(
                "[data-testid=package-runtime-frame]",
              ).length,
            }))
            .catch(() => ({ unreachable: true })),
        ),
      )
      console.log("RUNTIME_LOAD_FAILURE", JSON.stringify(states))
      await info.attach("runtime-load-failure", {
        body: JSON.stringify(states),
        contentType: "application/json",
      })
    } catch (diagnosticError) {
      failures.push(diagnosticError)
    }
  } finally {
    for (const owned of [viewers, participant]) {
      if (owned === undefined) {
        continue
      }

      try {
        await owned.close()
      } catch (closeError) {
        failures.push(closeError)
      }
    }
  }

  if (failures.length === 1) {
    throw failures[0]
  }

  if (failures.length > 1) {
    throw new AggregateError(
      failures,
      "Runtime display failure and cleanup errors",
      { cause: failures[0] },
    )
  }
})

test("bounded heavy TSX stays responsive and missing renderer heartbeat falls back without losing the room", async ({
  page,
  request,
  browser,
  browserName,
}, info) => {
  const style = `${browserName}-heavy-${Date.now()}`
  const installed = await installRuntimeFixture(request, style, {
    project: browserName,
    heavy: true,
  })
  await page.addInitScript((token) => {
    if (
      window !== window.top ||
      window.location.origin !== "http://127.0.0.1:3190"
    ) {
      return
    }

    localStorage.setItem("token", token)
  }, installed.token)
  await page.goto(`/party/manager/${installed.gameId}`)
  await page.getByTestId("platform-opening-start").click()
  await page.getByTestId("platform-opening-skip").click()
  await expectRuntimeLobby(page, installed.inviteCode, {
    kind: "sandbox",
    layout: style,
  })
  const context = await browser.newContext({
    ignoreHTTPSErrors: true,
    viewport: { width: 800, height: 600 },
  })
  const failures: unknown[] = []
  let participant:
    Awaited<ReturnType<typeof joinIdleRuntimePlayer>> | undefined = undefined

  try {
    participant = await joinIdleRuntimePlayer(browser, installed.inviteCode, {
      gameId: installed.gameId,
      layout: style,
    })
    await expect(page.getByTestId("host-connected-counter")).toHaveText("1 / 1")

    const display = await context.newPage()
    await display.goto(`/display/${installed.gameId}`)
    await expectRuntimeLobby(display, installed.inviteCode, {
      kind: "sandbox",
      layout: style,
    })
    await page.getByRole("button", { name: "Start", exact: true }).click()
    await expect(page.getByTestId("tadazz-show")).toHaveAttribute(
      "data-voting-open",
      "true",
      { timeout: 40_000 },
    )
    await page.getByTestId("host-pause-resume-btn").click()
    await expect(display.getByTestId("tadazz-show")).toHaveAttribute(
      "data-game-paused",
      "true",
    )
    await expect(
      display.frameLocator("iframe").locator("main"),
    ).toHaveAttribute("data-theme-layout", style)
    await waitForPhase(display, "voting")
    const paused = await display
      .frameLocator("iframe")
      .locator("aside strong")
      .innerText()
    await page.waitForTimeout(2500)
    expect(
      await display.frameLocator("iframe").locator("aside strong").innerText(),
    ).toBe(paused)
    const child = display
      .frames()
      .find((frame) => frame.url().includes("/render?"))

    if (!child) {
      throw new Error("Missing renderer")
    }

    // Stop only this opaque child document's timer callbacks, representing a
    // renderer that no longer emits health. Never block the host/process forever.
    await child.evaluate(() => {
      const highest = window.setInterval(() => undefined, 60_000)

      if (highest > 10_000) {
        throw new Error("Unexpected timer budget")
      }

      for (let id = 1; id <= highest; id += 1) {
        window.clearInterval(id)
      }
    })
    const started = Date.now()
    await expect(
      display.getByTestId("package-runtime-fallback"),
    ).toHaveAttribute("data-runtime-error", "HANDSHAKE_OR_HEARTBEAT_TIMEOUT", {
      timeout: 9000,
    })
    const fallbackMs = Date.now() - started
    await expect(display.getByTestId("tadazz-show")).toHaveAttribute(
      "data-show-theme",
      installed.themeId,
    )
    await expect(display.getByTestId("tadazz-show")).toHaveAttribute(
      "data-game-paused",
      "true",
    )
    await expect(page.getByTestId("package-runtime-frame")).toBeVisible()
    await page.getByTestId("host-pause-resume-btn").click()
    await page.getByTestId("host-end-timer-btn").click()
    await waitForPhase(page, "results")
    await expect(display.getByTestId("tadazz-question-panel")).toContainText(
      "Question 1",
    )
    await expect(display.getByTestId("tadazz-card-0")).toBeVisible()
    await expect(display.getByTestId("tadazz-card-0")).toBeInViewport({
      ratio: 0.9,
    })
    await expect
      .poll(() =>
        display.getByTestId("package-runtime-fallback").evaluate((element) => {
          const own = element.getBoundingClientRect()
          const parent = element.parentElement?.getBoundingClientRect()

          return parent && parent.height > 0 ? own.height / parent.height : 0
        }),
      )
      .toBeGreaterThan(0.98)
    await expect
      .poll(() =>
        display.getByTestId("tadazz-card-0").evaluate((element) => {
          let opacity = 1
          for (
            let node: Element | null = element;
            node;
            node = node.parentElement
          ) {
            opacity *= Number(getComputedStyle(node).opacity)
          }

          return opacity
        }),
      )
      .toBeGreaterThan(0.98)
    await display.screenshot({
      path: info.outputPath("heartbeat-safe-fallback.png"),
    })
    await display.reload()
    await waitForPhase(display, "results")
    await info.attach("runtime-watchdog-metrics", {
      body: JSON.stringify(
        {
          browserName,
          fallbackMs,
          boundedWorkMs: 60,
          workPeriodMs: 500,
          retainedRoom: true,
          resumedAndCompleted: true,
          rendererRecoveredAfterReload: true,
          scope:
            "Bounded CPU stress and stopped health callbacks; not a hard CPU/GPU isolation claim",
        },
        null,
        2,
      ),
      contentType: "application/json",
    })
  } catch (error) {
    failures.push(error)
  } finally {
    for (const owned of [context, participant]) {
      if (owned === undefined) {
        continue
      }

      try {
        await owned.close()
      } catch (closeError) {
        failures.push(closeError)
      }
    }
  }

  if (failures.length === 1) {
    throw failures[0]
  }

  if (failures.length > 1) {
    throw new AggregateError(
      failures,
      "Runtime watchdog failure and cleanup errors",
      { cause: failures[0] },
    )
  }
})
