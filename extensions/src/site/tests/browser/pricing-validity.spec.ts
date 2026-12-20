import { expect, test } from "@playwright/test"

// Independent copy oracle: Asana 1221287818766139 and 1221203110143886.
// The original site renders this synthetic public catalog. This is not a
// payment-provider, entitlement, production or physical-device acceptance test.
const standardCatalog = {
  enabled: true,
  configured: true,
  pricingPublished: true,
  environment: "live",
  currencies: ["GBP"],
  plans: [
    {
      id: "single-20",
      version: 1,
      kind: "single",
      participants: 20,
      games: 1,
      phoneMinutes: 0,
      phoneUnlimited: true,
      validityDays: 30,
      prices: [{ currency: "GBP", amountMinor: 5000 }],
    },
    {
      id: "single-50",
      version: 1,
      kind: "single",
      participants: 50,
      games: 1,
      phoneMinutes: 0,
      phoneUnlimited: true,
      validityDays: 30,
      prices: [{ currency: "GBP", amountMinor: 7000 }],
    },
    {
      id: "single-100",
      version: 1,
      kind: "single",
      participants: 100,
      games: 1,
      phoneMinutes: 0,
      phoneUnlimited: true,
      validityDays: 30,
      prices: [{ currency: "GBP", amountMinor: 10000 }],
    },
    {
      id: "single-250",
      version: 1,
      kind: "single",
      participants: 250,
      games: 1,
      phoneMinutes: 0,
      phoneUnlimited: true,
      validityDays: 30,
      prices: [{ currency: "GBP", amountMinor: 20000 }],
    },
  ],
} as const

const variedCatalog = {
  ...standardCatalog,
  plans: [
    standardCatalog.plans[0],
    { ...standardCatalog.plans[1], validityDays: 45 },
    { ...standardCatalog.plans[2], kind: "monthly", validityDays: 90 },
    {
      id: "single-250",
      version: 1,
      kind: "single",
      participants: 250,
      games: 1,
      phoneMinutes: 0,
      phoneUnlimited: true,
      prices: [{ currency: "GBP", amountMinor: 20000 }],
    },
  ],
}

// Keep expected copy independent of the translated JSON and render helpers.
const copy = {
  en: {
    direction: "ltr",
    participants: [
      "20 participants",
      "50 participants",
      "100 participants",
      "250 participants",
    ],
    prices: ["£50", "£70", "£100", "£200"],
    thirtyDays: "Valid for 30 days",
    variedNotes: ["Valid for 30 days", "Valid for 45 days", "Billed monthly"],
    savedGamePolicy:
      "Valid for 30 days per saved game · unlimited sessions and phone participation",
  },
  he: {
    direction: "rtl",
    participants: ["20 משתתפים", "50 משתתפים", "100 משתתפים", "250 משתתפים"],
    prices: ["50£", "70£", "100£", "200£"],
    thirtyDays: "בתוקף ל־30 ימים",
    variedNotes: ["בתוקף ל־30 ימים", "בתוקף ל־45 ימים", "חיוב חודשי"],
    savedGamePolicy: "בתוקף ל־30 ימים למשחק שמור · הפעלות וטלפוניה ללא הגבלה",
  },
} as const

test("pricing validity follows each plan without changing prices or monthly terms", async ({
  page,
}, testInfo) => {
  const { baseURL } = testInfo.project.use
  expect(
    baseURL,
    "This regression requires an isolated local site",
  ).toBeTruthy()
  expect(["127.0.0.1", "localhost", "[::1]"]).toContain(
    new URL(baseURL ?? "").hostname,
  )

  let varied = false
  await page.route("**/api/billing/catalog", async (route) => {
    expect(route.request().method()).toBe("GET")
    await route.fulfill({
      status: 200,
      json: varied ? variedCatalog : standardCatalog,
    })
  })

  for (const scenario of ["standard", "varied"] as const) {
    varied = scenario === "varied"
    for (const language of ["en", "he"] as const) {
      const expected = copy[language]
      for (const width of [390, 820, 1440]) {
        await test.step(`${scenario} ${language} ${width}px`, async () => {
          await page.setViewportSize({ width, height: 900 })
          await page.goto(`/?view=pricing&lng=${language}`)
          const cards = page.locator("article[data-billing-plan]")
          await expect(cards).toHaveCount(4)
          await expect(page.locator("html")).toHaveAttribute("lang", language)
          await expect(page.locator("html")).toHaveAttribute(
            "dir",
            expected.direction,
          )

          const evidenceName = `pricing-${scenario}-${language}-${width}`
          const screenshot = testInfo.outputPath(`${evidenceName}.png`)
          await page.screenshot({ path: screenshot, fullPage: true })
          await testInfo.attach(`${evidenceName}.png`, {
            path: screenshot,
            contentType: "image/png",
          })
          await testInfo.attach(`${evidenceName}.dom.txt`, {
            body: await page.locator("main").ariaSnapshot(),
            contentType: "text/plain",
          })
          const dimensions = await page.evaluate(() => ({
            width: window.innerWidth,
            height: window.innerHeight,
            devicePixelRatio: window.devicePixelRatio,
            scrollWidth: document.documentElement.scrollWidth,
            lang: document.documentElement.lang,
            direction: document.documentElement.dir,
          }))
          await testInfo.attach(`${evidenceName}.json`, {
            body: JSON.stringify({
              observedAtUtc: new Date().toISOString(),
              url: page.url(),
              fixture: scenario,
              ...dimensions,
            }),
            contentType: "application/json",
          })

          for (const [index, id] of [
            "single-20",
            "single-50",
            "single-100",
            "single-250",
          ].entries()) {
            const card = page.locator(`article[data-billing-plan="${id}"]`)
            await expect(card).toBeVisible()
            await expect(card.getByRole("heading", { level: 2 })).toHaveText(
              expected.participants[index],
            )
            const price = await card.locator(".pricing-amount bdi").innerText()
            expect(
              price.replace(/[\s\u200e\u200f\u202a-\u202e\u2066-\u2069]/gu, ""),
            ).toBe(expected.prices[index])

            const note = card.locator(".note")

            if (scenario === "varied" && id === "single-250") {
              await expect(
                note,
                "Absent validity must not invent terms",
              ).toHaveCount(0)
            } else {
              await expect(
                note,
                `PRICING_VALIDITY_COPY ${scenario} ${language} ${id}`,
              ).toHaveText(
                scenario === "standard"
                  ? expected.thirtyDays
                  : expected.variedNotes[index],
              )
            }

            expect(
              await card.evaluate((element) => {
                const box = element.getBoundingClientRect()

                return box.left >= -1 && box.right <= window.innerWidth + 1
              }),
            ).toBe(true)
          }

          await expect(
            cards.getByText(/One-time licence|רישיון חד־פעמי/u),
          ).toHaveCount(0)
          await expect(
            page.getByText(expected.savedGamePolicy, { exact: true }),
          ).toHaveCount(scenario === "standard" ? 1 : 0)
          expect(dimensions.width).toBe(width)
          expect(dimensions.height).toBe(900)
          expect(dimensions.scrollWidth).toBeLessThanOrEqual(width + 1)
        })
      }
    }
  }
})

test("monthly plans cannot inherit the shared saved-game terms", async ({
  page,
}) => {
  await page.route("**/api/billing/catalog", (route) =>
    route.fulfill({
      json: {
        ...standardCatalog,
        plans: [
          standardCatalog.plans[0],
          { ...standardCatalog.plans[1], kind: "monthly" },
        ],
      },
    }),
  )

  await page.goto("/?view=pricing&lng=en")
  await expect(
    page.getByText("Valid for 30 days", { exact: true }),
  ).toBeVisible()
  await expect(page.getByText("Billed monthly", { exact: true })).toBeVisible()
  await expect(
    page.getByText(copy.en.savedGamePolicy, { exact: true }),
  ).toHaveCount(0)
})
