/**
 * Paint the opening, round and closing screens of the Staff Party and Office
 * theme packages, and fail if any words leave the screen or are cut off.
 *
 * QA_OUT=<folder outside the repository> node qa/theme-package-fit/browser-check.mjs [package@version ...]
 */
import { mkdir, readFile, writeFile } from "node:fs/promises"
import { createServer } from "node:http"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { chromium } from "@playwright/test"
import { build } from "esbuild"

const root = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../../..",
)
const out = process.env.QA_OUT
if (!out) {
  throw new Error("Set QA_OUT to an evidence directory outside the repository")
}

const targets =
  process.argv.length > 2
    ? process.argv.slice(2)
    : ["staff-party-original@1.3.0", "office-plot-twist-original@1.0.3"]
const packages = path.join(root, "extensions/theme-packages")
const runtime = path.join(root, "extensions/src/presentation/package-runtime")
await mkdir(out, { recursive: true })

const long =
  "The end of term party for every single member of our wonderful school staff and their very patient families"
const titles = {
  short: ["The end of term party", "en"],
  long: [long, "en"],
  hebrew: ["מסיבת סוף השנה של צוות בית הספר", "he"],
  hebrewLong: [
    "מסיבת סוף השנה הגדולה של כל אנשי צוות בית הספר היסודי ובני המשפחות הסבלניות שלהם",
    "he",
  ],
  none: ["", "en"],
}
const film = (key) => ({
  // The check measures the settled screen, after the host reports the landing.
  mediaSlots: [`staff-motion:${key}`, "staff-motion:landed"].map((slot) => ({
    key: slot,
    type: "video",
    fit: "cover",
  })),
})
const podiumNames = {
  long: [
    "Alexandria Featherstonehaugh",
    "Chaya Mushka Lieberman-Rosenfeld",
    "Rivka Goldberg",
    "Maximilian Wolfeschlegelstein",
  ],
  hebrew: ["משפחת אברמוביץ׳־פרידלנדר", "שרה כהן", "חיה מושקא ליברמן", "דב"],
}
const staff = {}
for (const [name, [title, locale]] of Object.entries(titles)) {
  const opening = {
    phase: "opening",
    cardKind: "opening",
    title,
    cardTitle: title,
    locale,
  }
  const subtitle = "See who really knows the staff room best this year"
  staff[`cover-${name}`] = opening
  staff[`cover-${name}-subtitle`] = {
    ...opening,
    scene: { subtitle, description: "Have your phone ready." },
  }
  // The host supplies the film only on a stage at least this wide.
  staff[`film-${name}`] = { ...opening, ...film("opening") }
  staff[`film-${name}-subtitle`] = {
    ...opening,
    ...film("opening"),
    scene: { subtitle },
  }
  if (title) {
    staff[`film-round-${name}`] = {
      ...opening,
      ...film("round"),
      phase: "interlude",
      cardKind: "transition",
      scene: { roundNumber: 2 },
    }
  }
}
// Game screens from 1.3.0: long answers, results, photos, and any team size.
const picture =
  "data:image/gif;base64,R0lGODlhAQABAIAAAP///wAAACH5BAEAAAAALAAAAAABAAEAAAICRAEAOw=="
const answers = (labels, extra = () => ({})) =>
  labels.map((label, index) => ({ id: `a${index}`, label, ...extra(index) }))
const share = (index) => ({
  percent: [42, 18, 31, 9, 0][index],
  votes: 5 - index,
})
const longAnswers = [
  "Somebody finally answering the staffroom telephone",
  "The very last chocolate biscuit in the tin",
  "A photocopier that never jams on Monday",
  "Twenty uninterrupted minutes to mark books",
  "An endless snack cupboard",
]
const hebrewAnswers = [
  "רגע אחד של שקט",
  "שקית התה האחרונה בארון",
  "מדפסת שעובדת",
  "תיבת דואר ריקה לגמרי",
]
const room = {
  joinCode: "482113",
  joinPhoneNumber: "+44 20 7946 0000",
  questionNumber: 34,
  questionCount: 34,
}
const voting = { phase: "voting", remainingMs: 24000, deadline: 25000, ...room }
const results = { phase: "results", revealStage: "correct", ...room }
const names = [
  "Rivka Goldberg",
  "שרה כהן",
  "Alexandria Featherstonehaugh",
  "Moshe",
]
const team = (count) => ({
  phase: "leaderboard",
  cardKind: "leaderboard",
  cardTitle: "Final leaderboard",
  leaders: Array.from({ length: count }, (_, index) => ({
    label: names[index % 4],
    score: 9900 - index * 90,
    rank: index + 1,
  })),
})
const lobby = {
  phase: "lobby",
  cardKind: "lobby",
  title: "Staff Party — Out of Office!",
  joinCode: "482113",
  joinUrl: "https://example.com/game",
  joinPhoneNumber: "+44 20 7946 0000",
  lobbyInstructions: ["Call the number", "Enter the PIN", "Say your name"],
}
const callers = [
  ...names,
  "•••0142",
  "משפחת אברמוביץ׳־פרידלנדר מירושלים",
  "Maximiliana Wolfeschlegelsteinhausen",
  "Dov",
  "Chaya Mushka",
]
const register = (count) => ({
  ...lobby,
  lobbyInstructions: undefined,
  joinUrl: undefined,
  lobby: { playerDisplay: "connected", joinMode: "phone-only" },
  roster: Array.from({ length: count }, (_, index) => ({
    id: String(index),
    label: callers[index % callers.length],
    connected: index % 11 !== 10,
  })),
})
const web = { playerDisplay: "connected", joinMode: "both", showQr: true }
const staffGame = {
  ...Object.fromEntries(
    [0, 1, 12, 31, 100].map((count) => [`register-${count}`, register(count)]),
  ),
  "register-hebrew": {
    ...register(12),
    locale: "he",
    title: titles.hebrewLong[0],
  },
  "register-web": { ...register(31), joinUrl: lobby.joinUrl, lobby: web },
  "register-lines": {
    ...register(31),
    lobbyInstructions: lobby.lobbyInstructions,
    lobby: {
      ...web,
      showQr: false,
      dialNumbers: { uk: "+44 20 7946 0000", il: "+972 2 000 0000" },
    },
  },
  "vote-long": {
    ...voting,
    question: `${titles.long[0]}?`,
    answers: answers(longAnswers.slice(0, 4)),
  },
  "vote-five": {
    ...voting,
    question: "Which one?",
    answers: answers(longAnswers),
  },
  "vote-two": {
    ...voting,
    question: "Which one?",
    answers: answers(longAnswers.slice(0, 2)),
  },
  // The first authored question: its longest word once lost its last letter.
  "vote-short": {
    ...voting,
    question: "Which one?",
    answers: answers([
      "A proper coffee machine",
      "A massage chair",
      "An endless snack cupboard",
      "A five-minute silence button",
    ]),
  },
  "vote-hebrew": {
    ...voting,
    locale: "he",
    question: `${titles.hebrew[0]}?`,
    answers: answers(hebrewAnswers),
  },
  "vote-photos": {
    ...voting,
    question: "Which one?",
    answers: answers(longAnswers.slice(0, 4), () => ({
      display: "both",
      image: picture,
    })),
  },
  "vote-picture": {
    ...voting,
    question: "Where is it?",
    questionImage: picture,
    answers: answers(longAnswers.slice(0, 4)),
  },
  "vote-add-photo": {
    ...voting,
    question: "Where is it?",
    mediaSlots: [{ key: "staff-photo:add", type: "image", fit: "contain" }],
    answers: answers(["Location 1", "Location 2", "Location 3", "Location 4"]),
  },
  "results-five": {
    ...results,
    question: "Which one?",
    answers: answers(longAnswers, share),
  },
  "results-quiz": {
    ...results,
    question: "Which one?",
    revealStage: "correct",
    answers: answers(longAnswers.slice(0, 4), share).map((answer, index) => ({
      ...answer,
      correct: index === 0,
    })),
  },
  "winner-short": { winner: ["Rivka Goldberg"] },
  "winner-long": { winner: ["Alexandria Featherstonehaugh"] },
  "winner-hebrew": { winner: ["שרה כהן"] },
  "winner-two": { winner: ["Rivka Goldberg", "Alexandria Featherstonehaugh"] },
  "results-picture-five": {
    ...results,
    question: "Where is it?",
    questionImage: picture,
    answers: answers(longAnswers, share),
  },
  lobby,
  "lobby-hebrew": { ...lobby, locale: "he", title: titles.hebrewLong[0] },
  ...Object.fromEntries(
    [1, 2, 3, 4, 10, 30, 100].map((n) => [`team-${n}`, team(n)]),
  ),
  "film-team-3": { ...team(3), ...film("leaderboard") },
  // The drawers still move: their words may not be seen yet.
  "film-waiting": {
    ...team(3),
    phaseElapsedMs: 0,
    reducedMotion: false,
    paused: false,
    mediaSlots: film("leaderboard").mediaSlots.slice(0, 1),
  },
  "film-team-4": { ...team(4), ...film("leaderboard") },
  ...Object.fromEntries(
    Object.entries(podiumNames).flatMap(([name, names]) => {
      const scene = team(names.length)
      const named = {
        ...scene,
        leaders: scene.leaders.map((leader, index) => ({
          ...leader,
          label: names[index],
          score: 2882 - index * 36,
        })),
      }

      return [
        [`podium-${name}`, named],
        [`film-podium-${name}`, { ...named, ...film("leaderboard") }],
      ]
    }),
  ),
  "film-team-10": { ...team(10), ...film("leaderboard") },
}
const office = Object.fromEntries(
  ["en", "he"].map((locale) => [
    `closing-${locale}`,
    { phase: "closing", cardKind: "closing", title: "Thank you", locale },
  ]),
)
const views = [
  [1280, 720],
  [1366, 768],
  [1920, 1080],
  [1024, 768],
  [844, 390],
  [667, 375],
  [390, 844],
  [360, 640],
  [768, 1024],
]

async function bundle(id, version) {
  const source = path.join(packages, id, version, "theme/src")
  const css = id.startsWith("staff-") ? `import "${source}/style.css"` : ""
  await build({
    absWorkingDir: root,
    nodePaths: [path.join(root, "extensions/node_modules")],
    stdin: {
      resolveDir: path.join(root, "extensions"),
      loader: "tsx",
      contents: `
import { createRoot } from "react-dom/client"
import { flushSync } from "react-dom"
import "@fontsource-variable/rubik/index.css"
import Theme from "${source}/entry.tsx"
${css}
import { runtimeSnapshotSchema } from "${root}/extensions/src/core/packages/protocol"
import { ThemeRuntimeBoundary } from "${runtime}/sdk-components"
import { ThemeSDKProvider } from "${runtime}/sdk-context"
import { ScoredWinnerStage } from "${root}/extensions/src/presentation/tadazz-show/WinnerCelebration"
import { StaffPartyMotionLayer } from "${root}/extensions/src/presentation/package-runtime/staff-party-motion"
import { sandboxAnswerTypography } from "${root}/extensions/src/server/packages/sandbox-answer-typography"
const root = createRoot(document.getElementById("root")!)
const no = () => {}
let n = 0
;(window as any).draw = (scene: any) => {
  n++
  if (scene.winner) {
    // The platform draws this stage, not the package.
    flushSync(() => root.render(<div key={n} style={{ position: "fixed", inset: 0, fontFamily: "Rubik Variable" }}><ScoredWinnerStage names={scene.winner} title="Staff Party — Out of Office!" score="2,944 Points" reducedMotion themeId="staff-party-original" suppliedArt="staff-party" backdrop={<StaffPartyMotionLayer clip="winner" snapshot={{ paused: true, reducedMotion: true, phaseElapsedMs: 9000 }} />} /></div>))
    return
  }
  const snapshot = runtimeSnapshotSchema.parse({ roomId: "r" + n, questionId: "q" + n, epoch: 1, sequence: 1, role: "spectator", locale: "en", reducedMotion: true, title: "", question: "", answers: [], leaders: [], personalResult: null, serverTime: 1000, deadline: null, remainingMs: 0, paused: true, canAnswer: false, phaseElapsedMs: 9000, labels: { submit: "Submit", waiting: "Wait", results: "Results" }, ...scene })
  const sdk: any = { snapshot, asset: (name: string) => "/asset/${id}/${version}/" + name, submitAnswer: no, submitEstimation: no, requestAudioCue: no, openJoinLink: no, resolveStoryTie: no, reportMediaLayout: no, selectElement: no }
  // The live frame also runs this script, which may change the answer sizes.
  if (n === 1) {
    const script = document.createElement("script")
    script.textContent = sandboxAnswerTypography
    document.body.append(script)
  }
  flushSync(() => root.render(<ThemeSDKProvider key={n} runtime={sdk}><ThemeRuntimeBoundary><Theme {...sdk} /></ThemeRuntimeBoundary></ThemeSDKProvider>))
}`,
    },
    outfile: path.join(out, "build", `${id}@${version}.js`),
    bundle: true,
    format: "esm",
    jsx: "automatic",
    platform: "browser",
    target: "es2022",
    logLevel: "error",
    alias: {
      "@tadazz/theme-sdk": `${runtime}/sdk.tsx`,
      "@razzia/extensions": path.join(root, "extensions/src"),
      "@razzia/common": path.join(root, "packages/common/src"),
      "@razzia/web": path.join(root, "packages/web/src"),
    },
    external: ["/tadazz-show/*"],
    loader: {
      ".woff2": "dataurl",
      ".webp": "dataurl",
      ".png": "dataurl",
      ".svg": "dataurl",
    },
    define: {
      "process.env.NODE_ENV": '"production"',
      "import.meta.env": "{}",
    },
  })
}

const types = {
  ".js": "text/javascript",
  ".css": "text/css",
  ".webp": "image/webp",
}
const server = createServer(async (request, response) => {
  const { pathname } = new URL(request.url ?? "/", "http://localhost")
  const [, kind, ...rest] = decodeURIComponent(pathname).split("/")
  if (kind === "page") {
    response.writeHead(200, { "content-type": "text/html" })
    response.end(
      `<!doctype html><link rel="stylesheet" href="/build/${rest[0]}.css"><div id="root"></div><script type="module" src="/build/${rest[0]}.js"></script>`,
    )

    return
  }

  const base =
    kind === "build"
      ? path.join(out, "build")
      : kind === "tadazz-show"
        ? path.join(root, "packages/web/public/tadazz-show")
        : packages
  const file = path.resolve(base, ...rest)
  try {
    if (!file.startsWith(base + path.sep)) {
      throw new Error("outside")
    }

    const body = await readFile(file)
    response.writeHead(200, {
      "content-type": types[path.extname(file)] ?? "application/octet-stream",
    })
    response.end(body)
  } catch {
    response.writeHead(404)
    response.end()
  }
})
await new Promise((resolve) => {
  server.listen(0, "127.0.0.1", resolve)
})

/** Runs in the page: every line of words, against the screen and its boxes. */
function measure() {
  const words = [
    ...document.querySelectorAll(
      ".sp-cover-title, .sp-opening-motion-title, .sp-round-motion-title, .sp-subtitle, .sp-cover-copy > p, .tadazz-outro strong, .tadazz-outro p, .tadazz-outro b, .atelier-music-credit span, .sp-question-title, .sp-answer-content span, .sp-answer-percent, .sp-add-photo > strong, .sp-add-photo > span, .sp-lobby-title, .sp-room-join p, .sp-room-join output, .sp-room-join > span, .sp-room-join > a, .sp-extra-phone, .sp-stay, .sp-register h2, .sp-player-count, .sp-players bdi, .sp-register > footer > span, .sp-waiting, .sp-podium-head h1, .sp-score, .sp-podium-scene .sp-leader-name, .tdz-scored-winner-copy > *",
    ),
  ].filter((node) => node.textContent.trim() && !node.closest(".sp-sr-only"))
  const stage = document.querySelector(".stage")?.getBoundingClientRect()
  const bottom = stage?.bottom ?? innerHeight
  const problems = []
  for (const node of words) {
    const range = document.createRange()
    range.selectNodeContents(node)
    // A long player name ends in an ellipsis, so its own box is what is seen.
    const name = node.matches(".sp-leader-name")
    const box = (name ? node : range).getBoundingClientRect()
    const text = node.textContent.slice(0, 30)
    if (
      box.top < 0 ||
      box.left < 0 ||
      box.right > innerWidth ||
      box.bottom > bottom
    ) {
      problems.push(`off screen: ${text}`)
    }
    // An answer may wrap between words, never inside one.
    if (
      node.closest(".sp-answer-content, .sp-players, .tdz-scored-winner-copy")
    ) {
      const letters = document.createTreeWalker(node, NodeFilter.SHOW_TEXT)
      while (letters.nextNode()) {
        for (const word of letters.currentNode.data.matchAll(/[^\s\-־]+/gu)) {
          range.setStart(letters.currentNode, word.index)
          range.setEnd(letters.currentNode, word.index + word[0].length)
          const lines = new Set(
            [...range.getClientRects()].map((line) => Math.round(line.top)),
          )
          if (lines.size > 1) {
            problems.push(`broken word: ${word[0]}`)
          }
        }
      }
    }
    // House rule: no panel or glow behind the words of a game screen.
    if (node.matches(".sp-answer-percent, .tdz-scored-winner-copy > *")) {
      for (const layer of [node, node.parentElement]) {
        const css = getComputedStyle(layer)
        if (
          css.backgroundImage !== "none" ||
          css.backgroundColor !== "rgba(0, 0, 0, 0)" ||
          css.textShadow !== "none"
        ) {
          problems.push(`panel or glow behind: ${text}`)
        }
      }
    }
    // A word must stay inside its folder, cabinet or row.
    const card = node.closest(
      ".sp-answer, .sp-podium-scene li, .sp-players li, .sp-register, .sp-join-folder",
    )
    if (card) {
      const edge = card.getBoundingClientRect()
      if (
        box.left < edge.left - 1 ||
        box.right > edge.right + 1 ||
        box.top < edge.top - 1 ||
        box.bottom > edge.bottom + 1
      ) {
        problems.push(`outside its card: ${text}`)
      }
    }
    // The curtain has a gold fringe, and a projector may trim the edge.
    if (
      node.closest(".atelier-music-credit") &&
      bottom - box.bottom < stage.height * 0.05
    ) {
      problems.push(`too close to the bottom: ${text}`)
    }
    for (
      let parent = node;
      parent && parent !== document.body;
      parent = parent.parentElement
    ) {
      if (
        // The podium follows its film, which a very wide screen crops.
        !node.closest(".sp-podium-scene") &&
        /auto|scroll|hidden/u.test(getComputedStyle(parent).overflowY) &&
        parent.scrollHeight > parent.clientHeight + 2
      ) {
        problems.push(`cut by its box: ${text}`)
        break
      }
    }
  }
  // Points stand on the label plate of their drawer, name and rank on the card
  // above it. Shares of the cabinet, measured on the last frame of the film.
  const cabinets = [
    { card: [7.3, 1.5, 92.9, 43.2], plate: [23.4, 59.2, 76.8, 72.4] },
    { card: [11.8, 2, 95.3, 45.4], plate: [24.5, 61.7, 77.1, 75.4] },
    { card: [5.8, 1, 88.4, 47.6], plate: [24.5, 62.2, 74.7, 76.3] },
  ]
  for (const [index, item] of [
    ...document.querySelectorAll(".sp-podium-scene li:nth-child(-n + 3)"),
  ].entries()) {
    if (getComputedStyle(item).position !== "absolute") {
      continue
    }

    const outer = item.getBoundingClientRect()
    for (const [query, part] of [
      [".sp-rank", "card"],
      [".sp-leader-name", "card"],
      [".sp-score", "plate"],
    ]) {
      const range = document.createRange()
      range.selectNodeContents(item.querySelector(query))
      const text = range.getBoundingClientRect()
      const [left, top, right, foot] = cabinets[index][part]
      if (
        text.left < outer.left + (outer.width * left) / 100 ||
        text.right > outer.left + (outer.width * right) / 100 ||
        text.top < outer.top + (outer.height * top) / 100 ||
        text.bottom > outer.top + (outer.height * foot) / 100
      ) {
        problems.push(`outside its ${part}: ${range.toString()}`)
      }
    }
  }
  for (const node of document.querySelectorAll(
    '[data-waiting="true"] li:nth-child(-n + 3) > *',
  )) {
    if (getComputedStyle(node).opacity !== "0") {
      problems.push(`seen before its drawer lands: ${node.textContent}`)
    }
  }
  // The way to call is the largest text of the join screen, the PIN is second.
  const size = (query) =>
    Math.max(
      0,
      ...[...document.querySelectorAll(query)].map((node) =>
        Number.parseFloat(getComputedStyle(node).fontSize),
      ),
    )
  const phone = size("[data-tadazz-join-phone]")
  const pin = size("[data-tadazz-join-code]")
  const other = size(
    ".sp-lobby-title, .sp-register h2, .sp-player-count strong, .sp-players bdi",
  )
  if (phone && document.querySelector(".sp-register")) {
    if (!(phone > pin && pin > other)) {
      problems.push(`join sizes: ${phone} / ${pin} / ${other}`)
    }
  }
  if (document.documentElement.scrollHeight > innerHeight + 1) {
    problems.push("the page scrolls")
  }

  return { words: words.length, problems }
}

const failures = []
let checked = 0
const browser = await chromium.launch({ args: ["--disable-dev-shm-usage"] })
try {
  for (const target of targets) {
    const [id, version] = target.split("@")
    await bundle(id, version)
    const game = id.startsWith("staff-") && !/^1\.[0-2]\./u.test(version)
    const scenes = id.startsWith("staff-")
      ? { ...staff, ...(game ? staffGame : {}) }
      : office
    for (const [width, height] of views) {
      const page = await browser.newPage({ viewport: { width, height } })
      page.on("pageerror", (error) => failures.push(`${target}: ${error}`))
      await page.goto(
        `http://127.0.0.1:${server.address().port}/page/${target}`,
      )
      await page.waitForFunction(() => Boolean(window.draw))
      for (const [name, scene] of Object.entries(scenes)) {
        // Phones may scroll a question or a long list. Shared screens may not.
        const list = /^team-(?:30|100)$/u.test(name) && width < 1000
        if (scenes !== office && name in staffGame) {
          if (list || (width < 1000 && (width > height || height < 800))) {
            continue
          }
        }
        if (name.startsWith("film-") && width / height < 1.34) {
          continue
        }
        await page.evaluate((next) => window.draw(next), scene)
        await page.evaluate(() => document.fonts.ready)
        await page.waitForTimeout(120)
        const { words, problems } = await page.evaluate(measure)
        checked++
        const label = `${target} ${width}x${height} ${name}`
        if (!words && name !== "cover-none") {
          problems.push("no words found")
        }
        failures.push(...problems.map((problem) => `${label}: ${problem}`))
        if (process.env.QA_SHOTS) {
          await page.screenshot({
            path: path.join(out, `${label.replaceAll(" ", "-")}.jpg`),
            type: "jpeg",
            quality: 72,
          })
        }
      }
      await page.close()
    }
  }
} finally {
  await browser.close()
  server.close()
}
await writeFile(path.join(out, "failures.json"), JSON.stringify(failures))
console.log(`${checked} screens, ${failures.length} problems`)
for (const failure of failures) {
  console.log(failure)
}
process.exitCode = failures.length ? 1 : 0
