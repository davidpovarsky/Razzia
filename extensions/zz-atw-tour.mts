import { chromium, type Page } from "@playwright/test"
import { mkdirSync, readFileSync } from "node:fs"
import { getPublicDemo } from "./src/core/show-library/public-demo-catalogue"
import { authoredShowToNativeBundleDraft } from "./src/core/show-authoring-convert"
const out = process.env.OUT!, base = "http://127.0.0.1:" + process.env.WEB; mkdirSync(out, { recursive: true })
const he = process.env.LNG === "he", N = Number(process.env.PLAYERS || 5)
const fruit = ["banana", "strawberry", "raspberry", "cherry"].map((n) => `/tadazz-show/great-guessoff/${n}.webp`)
const demo = structuredClone(getPublicDemo("around-the-world")!.show) as any
const qs = demo.cards.filter((c: any) => c.kind === "quiz")
const by = (k: string) => demo.cards.find((c: any) => c.key === k)
const T = he ? { q1: "באיזו יבשת נמצאת קניה?", a1: ["אסיה", "אפריקה", "אירופה", "אמריקה הדרומית"], q2: "איזו תמונה מציגה תות שדה?", q3: "איזה מהפירות האלה הוא בעצם ענבה מבחינה בוטנית, למרות שרוב האנשים לא יודעים?", a3: ["בננה", "תות שדה", "פטל אדום מהגינה של סבתא", "דובדבן"], q4: "מה רואים בתמונה הגדולה?", mid: "המסע ממשיך", board: "המטיילים המובילים", win: "המטייל המוביל", open: "מסביב לעולם", players: ["אברהם יצחק בן־דוד", "שרה", "יעקב", "רחל כהן־לוי", "משה"] }
  : { q1: qs[0].question, a1: qs[0].answers.map((a: any) => a.text), q2: "Which picture shows a strawberry?", q3: "Which of these is actually a berry in the botanical sense, although most people would never guess it?", a3: ["Banana", "Strawberry", "A raspberry from the garden", "Cherry"], q4: "What is in the big picture?", mid: "The journey continues", board: "Top explorers", win: "Top explorer", open: "Around the World", players: ["Ava", "Joel", "Leah", "Alexandra Montgomery", "Ruth"] }
const mk = (key: string, i: number, question: string, texts: string[], extra: any = {}, pics?: string[], display?: string) => ({ ...structuredClone(qs[i]), key, question, timeSeconds: 20, answers: texts.map((text, n) => ({ ...qs[i].answers[n], text, ...(pics ? { imageUrl: pics[n], alt: text, display } : {}) })), ...extra })
demo.cards = [{ ...by("welcome"), title: T.open }, by("how-to-play"), mk("q-text", 0, T.q1, T.a1), mk("q-photo", 1, T.q2, T.a3, {}, fruit, "image"), { ...by("halfway"), title: T.mid }, mk("q-both", 2, T.q3, T.a3, {}, fruit, "both"), mk("q-main", 3, T.q4, T.a3, { media: { type: "image", url: fruit[1] } }), { ...by("final-scores"), title: T.board }, { ...by("thank-you"), title: T.win }]
const native = authoredShowToNativeBundleDraft(demo); if (!native.bundleDraft) throw new Error(JSON.stringify(native))
const { quizz, extras } = native.bundleDraft as any
const lobby = { joinMode: "both", showPin: true, playerDisplay: "connected", dialNumber: "020 7946 0123", showQr: process.env.QR === "1" }
extras.defaults = { ...extras.defaults, lobby, ...(he ? { presentationLocale: "he" } : {}) }
const mail = new URL("./.site-test-config/test-mail.json", import.meta.url)
const b = await chromium.launch({ args: ["--disable-dev-shm-usage"] })
const ctx = (w = 1920, h = 1080) => b.newContext({ baseURL: base, viewport: { width: w, height: h }, locale: "en-US" })
const c = await ctx(1280, 800), page = await c.newPage(); let step = "register", err: unknown
const errors: string[] = []
try {
  const address = `atw-${Date.now()}@example.invalid`, password = "Local-only-test-passphrase-2026"
  await page.goto("/signup"); await page.getByLabel("Email address", { exact: true }).fill(address); await page.getByLabel("Password", { exact: true }).fill(password)
  await page.getByRole("button", { name: "Create free account", exact: true }).click(); await page.getByRole("heading", { name: "Check your inbox." }).waitFor()
  await page.getByLabel("Six-digit code").fill(JSON.parse(readFileSync(mail, "utf8"))[address].code); await page.getByRole("button", { name: "Verify email", exact: true }).click()
  await page.getByText("Email verified. You can now log in.", { exact: true }).waitFor(); await page.getByLabel("Password", { exact: true }).fill(password); await page.getByRole("button", { name: "Log in", exact: true }).click()
  await page.waitForURL(/\/studio$/u); step = "save"
  const token = await page.evaluate(() => localStorage.getItem("token"))
  const saved = await page.request.post("/api/extensions/quizzes", { headers: { Authorization: `Bearer ${token}` }, data: { quizz, extras } })
  if (!saved.ok()) throw new Error(`${saved.status()} ${(await saved.text()).slice(0, 600)}`)
  const { quizId } = await saved.json(); step = "room"
  await page.goto(`/studio/prepare?quiz=${encodeURIComponent(quizId)}`); await page.getByRole("button", { name: "Open waiting room" }).first().click()
  await page.waitForURL(/\/party\/manager\//u); step = "opening"
  const start = page.getByTestId("platform-opening-start"), skip = page.getByTestId("platform-opening-skip")
  await start.or(skip).first().waitFor({ timeout: 25000 }); if (await start.isVisible()) await start.click(); await skip.waitFor({ timeout: 20000 }); await skip.click()
  const pin = (await page.getByTestId("manager-control-toolbar").getByTestId("host-room-pin").textContent({ timeout: 25000 }))!.trim(); step = "display " + pin
  const gameId = new URL(page.url()).pathname.split("/").at(-1)
  const dc = await ctx(...((process.env.SIZE || "1920x1080").split("x").map(Number) as [number, number])); const d = await dc.newPage(); d.on("pageerror", (e) => errors.push(String(e).slice(0, 200)))
  if (he) await d.addInitScript(() => localStorage.setItem("i18nextLng", "he"))
  await d.goto(`/display/${gameId}`); await d.waitForTimeout(3000)
  let n = 0; const shot = async (name: string) => { await d.screenshot({ path: `${out}/${String(n++).padStart(2, "0")}-${name}.jpg`, type: "jpeg", quality: 88 }); console.log("shot", name) }
  const probe = async (tag: string) => { if (process.env.PROBE !== "1") return; const r = await d.evaluate(() => { const out: string[] = []; const W = innerWidth * innerHeight; for (const el of document.querySelectorAll("body *")) { const b = el.getBoundingClientRect(); for (const ps of ["", "::before", "::after"]) { const c = getComputedStyle(el, ps || undefined); if (ps && (c.content === "none" || c.content === "normal")) continue; const has = c.backgroundImage !== "none" || !/rgba\(0, 0, 0, 0\)|transparent/.test(c.backgroundColor) || c.filter !== "none" || c.backdropFilter !== "none"; const big = ps ? parseFloat(c.width) * parseFloat(c.height) > W * 0.3 : b.width * b.height > W * 0.3; if (has && big && c.display !== "none") out.push(`${el.tagName.toLowerCase()}.${String(el.getAttribute("class") || "").slice(0, 60)}[${el.getAttribute("data-testid") || ""}]${ps} z${c.zIndex} o${c.opacity} ${c.backgroundColor} ${c.backgroundImage.slice(0, 110)} f:${c.filter} bf:${c.backdropFilter}`) } } for (const q of [".guide-title", ".vote-status", ".tdz-question-transition-title"]) { const e = document.querySelector(q); if (e) { const c = getComputedStyle(e); out.push(`${q} color ${c.color} bg ${c.backgroundImage.slice(0, 60)} border ${c.border} anc ${[...(function* (n: Element | null) { while (n) { yield n.getAttribute("class")?.slice(0, 40) + (n.hasAttribute("data-around-the-world") ? "<ATW>" : ""); n = n.parentElement } })(e)].slice(0, 8).join(" < ")}`) } } return out }); console.log("PROBE", tag, "\n  " + r.join("\n  ")) }
  await probe("lobby"); await shot("lobby-empty"); const players: Page[] = []
  for (let i = 0; i < N; i++) { const pc = await ctx(390, 780), p = await pc.newPage(); step = "join " + i; await p.goto(`/?pin=${pin}`); await p.locator("input").last().fill(T.players[i] ?? `Player ${i + 1}`); await p.getByRole("button", { name: /submit|שלח|כניסה/i }).first().click(); await p.waitForTimeout(1500); players.push(p) }
  await d.waitForTimeout(2500); await shot("lobby")
  const state = () => d.locator(".tzv4-stage").first().evaluate((s) => `${s.getAttribute("data-v4-scene")}|${s.getAttribute("data-theme-slot")}|${s.getAttribute("data-question-key")}`).catch(() => "none")
  const advance = async () => { const btn = page.getByTestId("manager-control-toolbar").getByRole("button", { name: /start|next|continue|skip|show|reveal|התחל|הבא|המשך|דלג/i }); const list = await btn.evaluateAll((x) => x.map((e) => (e.getAttribute("aria-label") || e.textContent || "").trim() + ((e as HTMLButtonElement).disabled ? "(off)" : ""))); return list }
  console.log("toolbar", JSON.stringify(await advance())); await page.screenshot({ path: `${out}/host.jpg`, type: "jpeg", quality: 60 })
  step = "play"; await page.getByRole("button", { name: /^Start/ }).first().click()
  let last = "", same = 0; const answered = new Set<string>()
  for (let t = 0; t < Number(process.env.TICKS || 400); t++) {
    const s = await state(); if (s !== last) { last = s; same = 0; await d.waitForTimeout(s.startsWith("idle|interlude") ? 700 : 1700); const nm = s.replace(/[^a-z0-9-]+/giu, "_").slice(0, 60); await shot(nm); if (/^survey-results\|resultsReveal|^leaderboard|^idle\|closing/.test(s)) { await d.waitForTimeout(3200); await shot(nm + "-settled") } } else same++
    if (/countdown|voting|picture|question-image/.test(s) && !answered.has(s)) { let any = false; for (const [i, p] of players.entries()) { const pick = [1, 1, 0, 1, 3][i % 5]; const btn = p.locator("button:not([disabled])").filter({ hasText: /\S/ }).or(p.locator('[data-testid^="photo-card-choice"]')); const count = await btn.count(); if (count >= 4) { await btn.nth(pick).click({ timeout: 1500 }).catch(() => {}); any = true } } if (any) answered.add(s) }
    if (same === 3) { const nx = page.getByRole("button", { name: /^(Next|Next screen|Continue)$/ }).first(); if (await nx.isVisible().catch(() => false)) await nx.click({ timeout: 1500 }).catch(() => {}); same = 0 }
    await d.waitForTimeout(500)
  }
  await players[0]?.screenshot({ path: `${out}/player.jpg`, type: "jpeg", quality: 60 })
} catch (e) { err = e }
if (err) { console.log("FAILED at", step, String(err).slice(0, 700)); await page.screenshot({ path: `${out}/fail.jpg`, type: "jpeg", quality: 60 }) }
console.log("errors", errors); await b.close()
