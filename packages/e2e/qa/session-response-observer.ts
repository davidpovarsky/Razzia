import { expect, type Page } from "@playwright/test"

interface ObservationState {
  completedGuestBodies: number
  originalFetch: typeof fetch
  wrappedFetch: typeof fetch
}

interface ObservationWindow extends Window {
  __tqlSessionResponseObservation?: ObservationState
}

/**
 * Observe the original response parser without replacing its data. The next
 * task runs after the parser's promise continuations, including session writes.
 */
export async function observeOriginalGuestProcessing(page: Page) {
  const script = await page.addInitScript((expectedUrl) => {
    const target = window as unknown as ObservationWindow
    const originalFetch = window.fetch
    const state: ObservationState = {
      completedGuestBodies: 0,
      originalFetch,
      wrappedFetch: originalFetch,
    }
    const wrappedFetch: typeof fetch = (...args) =>
      originalFetch.apply(window, args).then((response) => {
        if (response.url === expectedUrl) {
          const originalJson: () => Promise<unknown> =
            response.json.bind(response)

          response.json = () =>
            originalJson().then((body: unknown) => {
              if (
                body !== null &&
                typeof body === "object" &&
                "role" in body &&
                body.role === "player"
              ) {
                setTimeout(() => {
                  state.completedGuestBodies += 1
                }, 0)
              }

              return body
            })
        }

        return response
      })

    state.wrappedFetch = wrappedFetch
    target.__tqlSessionResponseObservation = state
    window.fetch = wrappedFetch
  }, "http://localhost:3000/api/auth/session")

  return {
    async waitForOriginalGuestProcessing() {
      await expect
        .poll(() =>
          page.evaluate(
            () =>
              (window as unknown as ObservationWindow)
                .__tqlSessionResponseObservation?.completedGuestBodies ?? 0,
          ),
        )
        .toBe(1)
    },
    async dispose() {
      await script.dispose()

      if (!page.isClosed()) {
        await page.evaluate(() => {
          const target = window as unknown as ObservationWindow
          const state = target.__tqlSessionResponseObservation

          if (state && window.fetch === state.wrappedFetch) {
            window.fetch = state.originalFetch
          }

          delete target.__tqlSessionResponseObservation
        })
      }
    },
  }
}
