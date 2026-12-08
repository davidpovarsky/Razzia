# Instructions

- Following Playwright test failed.
- Explain why, be concise, respect Playwright best practices.
- Provide a snippet of code with the fix, if possible.

# Test info

- Name: quality-lab-golden.spec.ts >> TQL-07 independent all-type score oracle, host/display agreement and reload recovery
- Location: tests/quality-lab-golden.spec.ts:49:1

# Error details

```
Error: {"error":"errors:quizz.cooldownTooShort"}

expect(received).toBeTruthy()

Received: false
```

# Test source

```ts
  5   | import { answer, confirm, expectPoints, joinGame } from "../utils/player"
  6   | import { t } from "../utils/i18n"
  7   | 
  8   | // Independent acceptance oracle: these expected scores come from the rules,
  9   | // never from the scoring implementation or a response that is being checked.
  10  | const expectedPoints = [500, 1000, 800, 1550]
  11  | type Wire = { direction: string; payload: string; at: number }
  12  | function capture(page: Page, wire: Wire[]) {
  13  |   page.on("websocket", (socket) => {
  14  |     socket.on("framereceived", ({ payload }) =>
  15  |       wire.push({
  16  |         direction: "received",
  17  |         payload: payload.toString(),
  18  |         at: Date.now(),
  19  |       }),
  20  |     )
  21  |     socket.on("framesent", ({ payload }) =>
  22  |       wire.push({
  23  |         direction: "sent",
  24  |         payload: payload.toString(),
  25  |         at: Date.now(),
  26  |       }),
  27  |     )
  28  |   })
  29  | }
  30  | 
  31  | async function manualCompletion(host: Page) {
  32  |   await host.getByRole("button", { name: t("game:settings.title") }).click()
  33  |   const dialog = host.getByRole("dialog")
  34  |   const all = dialog.getByTestId("settings-end-on-all-answered")
  35  |   if ((await all.getAttribute("aria-checked")) === "true") await all.click()
  36  |   await expect(all).toHaveAttribute("aria-checked", "false")
  37  |   const auto = dialog.getByRole("switch", {
  38  |     name: t("game:settings.autoAdvance.label"),
  39  |     exact: true,
  40  |   })
  41  |   if ((await auto.getAttribute("aria-checked")) === "true") await auto.click()
  42  |   await expect(auto).toHaveAttribute("aria-checked", "false")
  43  |   await dialog
  44  |     .getByRole("button", { name: t("common:save"), exact: true })
  45  |     .click()
  46  |   await expect(dialog).toBeHidden()
  47  | }
  48  | 
  49  | test("TQL-07 independent all-type score oracle, host/display agreement and reload recovery", async ({
  50  |   page: host,
  51  |   browser,
  52  |   request,
  53  | }, info) => {
  54  |   const wire: Wire[] = []
  55  |   capture(host, wire)
  56  |   const auth = await request.post("/api/auth/manager", {
  57  |     data: { password: "e2e-password" },
  58  |   })
  59  |   expect(auth.status()).toBe(200)
  60  |   const { token } = (await auth.json()) as { token: string }
  61  |   const title = `TQL independent scoring ${randomUUID()}`
  62  |   const questions = [
  63  |     {
  64  |       type: "single",
  65  |       question: "TQL single worth 500",
  66  |       answers: ["Right", "Wrong"],
  67  |       solutions: [0],
  68  |       cooldown: 0,
  69  |       time: -1,
  70  |       maxPoints: 500,
  71  |     },
  72  |     {
  73  |       type: "multi",
  74  |       question: "TQL balanced partial credit",
  75  |       answers: ["Red", "Blue", "Green"],
  76  |       solutions: [0, 1],
  77  |       cooldown: 0,
  78  |       time: -1,
  79  |       options: { scoringMode: "balanced" },
  80  |     },
  81  |     {
  82  |       type: "multi",
  83  |       question: "TQL strict partial answer loses 200",
  84  |       answers: ["Red", "Blue", "Green"],
  85  |       solutions: [0, 1],
  86  |       cooldown: 0,
  87  |       time: -1,
  88  |       penalty: 200,
  89  |       options: { scoringMode: "strict" },
  90  |     },
  91  |     {
  92  |       type: "estimation",
  93  |       question: "TQL estimate 50 within margin 10",
  94  |       answers: [],
  95  |       solutions: [50],
  96  |       cooldown: 0,
  97  |       time: -1,
  98  |       options: { inputMode: "input", min: 0, max: 100, step: 1, margin: 10 },
  99  |     },
  100 |   ]
  101 |   const saved = await request.post("/api/quizz", {
  102 |     headers: { Authorization: `Bearer ${token}` },
  103 |     data: { id: randomUUID(), subject: title, gameMode: "quiz", questions },
  104 |   })
> 105 |   expect(saved.ok(), await saved.text()).toBeTruthy()
      |                                          ^ Error: {"error":"errors:quizz.cooldownTooShort"}
  106 |   const pin = await createGame(host, title)
  107 |   const gameId = /\/party\/manager\/([0-9a-f-]{36})/u.exec(
  108 |     new URL(host.url()).pathname,
  109 |   )?.[1]
  110 |   expect(gameId).toBeTruthy()
  111 |   await manualCompletion(host)
  112 |   const ctx = await browser.newContext({
  113 |     viewport: { width: 390, height: 844 },
  114 |     locale: "en-US",
  115 |   })
  116 |   const player = await ctx.newPage()
  117 |   const display = await browser.newPage({
  118 |     viewport: { width: 1920, height: 1080 },
  119 |     locale: "en-US",
  120 |   })
  121 |   capture(player, wire)
  122 |   capture(display, wire)
  123 |   const errors: string[] = []
  124 |   for (const page of [host, player, display])
  125 |     page.on("pageerror", (e) => errors.push(e.message))
  126 |   try {
  127 |     await joinGame(player, pin, "TQL Alice")
  128 |     await display.goto(`/display/${gameId}`)
  129 |     await startGame(host)
  130 |     for (let index = 0; index < 4; index++) {
  131 |       await test.step(`Question ${index + 1}: independently expected total ${expectedPoints[index]}`, async () => {
  132 |         if (index === 0) await answer(player, "Right")
  133 |         else if (index < 3) {
  134 |           await answer(player, "Red")
  135 |           await confirm(player)
  136 |         } else {
  137 |           await player.getByLabel(t("game:estimation.yourAnswer")).fill("55")
  138 |           await confirm(player)
  139 |         }
  140 |         const end = host.getByTestId("host-end-timer-btn")
  141 |         await expect(end).toBeEnabled()
  142 |         await end.click()
  143 |         await expectPoints(player, expectedPoints[index])
  144 |         if (index === 0) {
  145 |           await player.reload()
  146 |           await expectPoints(player, 500)
  147 |           await display.reload()
  148 |           await expect(host.getByTestId("tadazz-show")).toHaveAttribute(
  149 |             "data-show-scene",
  150 |             "results",
  151 |           )
  152 |           await expect(display.getByTestId("tadazz-show")).toHaveAttribute(
  153 |             "data-show-scene",
  154 |             "results",
  155 |           )
  156 |         }
  157 |         await player.screenshot({
  158 |           path: info.outputPath(`player-question-${index + 1}.png`),
  159 |         })
  160 |         await next(host)
  161 |       })
  162 |     }
  163 |     await expect(
  164 |       player.getByText(t("game:rank", { count: 1, ordinal: true })),
  165 |     ).toBeVisible()
  166 |     expect(errors).toEqual([])
  167 |   } finally {
  168 |     const artifact = info.outputPath("native-wire-and-oracle.json")
  169 |     writeFileSync(
  170 |       artifact,
  171 |       JSON.stringify({ expectedPoints, title, gameId, errors, wire }, null, 2),
  172 |     )
  173 |     await info.attach("native-wire-and-oracle", {
  174 |       path: artifact,
  175 |       contentType: "application/json",
  176 |     })
  177 |     await display.close()
  178 |     await ctx.close()
  179 |   }
  180 | })
  181 | 
```