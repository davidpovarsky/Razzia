import {
  test as base,
  expect,
  type BrowserContext,
  type BrowserContextOptions,
  type Page,
} from "@playwright/test"

import {
  collectFullShowFocusObserver,
  installFullShowFocusObserver,
} from "../qa/full-show-focus-observer"

type NewPage = (options?: BrowserContextOptions) => Promise<Page>

export const closePage = async (page: Page) => {
  if (page.isClosed()) {
    return
  }

  // Edge can expose an empty download tab before its document initializes.
  // Running beforeunload on that tab does not reliably request its closure.
  if (page.url() === "about:blank") {
    await page.close()

    return
  }

  await Promise.all([
    page.waitForEvent("close"),
    page.close({ runBeforeUnload: true }),
  ])
}

const closeContext = async (context: BrowserContext) => {
  await Promise.all(context.pages().map(closePage))
  await context.close()
}

export const test = base.extend<{ newPage: NewPage }>({
  context: async ({ context }, use, testInfo) => {
    const focusDiagnostic =
      process.env.TADAZZ_SHOW_FOCUS_DIAGNOSTIC === "1" &&
      testInfo.file.endsWith("/tadazz-full-show-parity.spec.ts") &&
      testInfo.title.startsWith("A01, A02,")

    if (focusDiagnostic) {
      await installFullShowFocusObserver(context)
    }

    await use(context)

    try {
      if (focusDiagnostic) {
        await collectFullShowFocusObserver(context, testInfo)
      }
    } finally {
      await Promise.all(context.pages().map(closePage))
    }
  },
  newPage: async ({ browser }, use) => {
    const contexts: BrowserContext[] = []

    await use(async (options) => {
      const context = await browser.newContext(options)

      contexts.push(context)

      return context.newPage()
    })

    await Promise.all(contexts.map(closeContext))
  },
})

export { expect }
