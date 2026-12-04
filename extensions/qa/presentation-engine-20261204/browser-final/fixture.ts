import { createPublicPreviewProvider } from "@qa-source/site/components/game-preview/public-provider"
import type { GamePreviewSession } from "@qa-source/site/components/game-preview/contracts"

// Read-only consumer of the real provider. The provider loads the digest-verified
// candidate renderer; this harness neither renders a game nor changes its data.
const refs: HTMLMediaElement[] = []
const plays: Array<{ url: string; at: number }> = []
const cues: Array<{ name: string; at: number }> = []
const errors: string[] = []
const nativePlay = HTMLMediaElement.prototype.play
HTMLMediaElement.prototype.play = function () {
  if (!refs.includes(this)) refs.push(this)
  plays.push({ url: this.currentSrc || this.src, at: performance.now() })
  return nativePlay.call(this)
}
window.addEventListener("tadazz:sfx", (event) => {
  cues.push({ name: (event as CustomEvent).detail?.name, at: performance.now() })
})
const stage = document.getElementById("stage")!
const status = document.getElementById("status")!
const signal = () => new AbortController().signal
let session: GamePreviewSession | undefined
let draft: any
let openings = 0
let disposals = 0
let notices = 0
let unsubscribe: (() => void) | undefined
const fail = (value: unknown) => {
  errors.push(String(value))
  status.textContent = String(value)
  status.dataset.failed = "true"
}
async function dispose() {
  unsubscribe?.()
  unsubscribe = undefined
  const previous = session
  session = undefined
  if (previous) {
    await previous.dispose()
    disposals += 1
  }
}
async function open(id: string, reducedMotion = false, locale = "en") {
  await dispose()
  delete status.dataset.ready
  delete status.dataset.failed
  const result = await createPublicPreviewProvider().open(
    { kind: "published-demo", catalogueId: id },
    signal(),
    { locale: locale as "en", reducedMotion },
  )
  if (result.status !== "ready") throw new Error(JSON.stringify(result))
  session = result.session
  const response = await fetch("/api/extensions/preview/public/" + encodeURIComponent(id))
  if (!response.ok) throw new Error("Public source projection unavailable")
  draft = await response.json()
  if (draft.source.immutableRevision !== session.source.immutableRevision) {
    throw new Error("Fixture/provider source mismatch")
  }
  await session.mount(stage, { muted: true })
  openings += 1
  unsubscribe = session.subscribe(() => { notices += 1 })
  status.dataset.ready = "true"
  status.textContent = id
}
const normalize = (value: string) => value.replace(/\s+/gu, " ").trim()
const rect = (element: Element) => {
  const value = element.getBoundingClientRect()
  return { x: value.x, y: value.y, width: value.width, height: value.height, right: value.right, bottom: value.bottom }
}
const visible = (element: Element) => {
  const style = getComputedStyle(element)
  const box = element.getBoundingClientRect()
  return style.visibility !== "hidden" && style.display !== "none" && box.width > 0 && box.height > 0
}
function inspect() {
  if (!session) throw new Error("No provider session")
  const snapshot = session.snapshot()
  const index = session.chapters.findIndex(chapter => chapter.id === snapshot.chapterId)
  const chapter = session.chapters[index]
  const card = draft.show.cards.find((item: any) => item.key === chapter.authoredKey)
  const shadow = stage.shadowRoot!
  const native = shadow.querySelector<HTMLElement>("[data-native-application-preview]")
  const theme = shadow.querySelector<HTMLElement>("[data-preview-theme]")
  const panel = shadow.querySelector<HTMLElement>('[data-testid="tadazz-question-panel"]')
  const choices = [...shadow.querySelectorAll<HTMLElement>("[data-v4-choice]")].filter(visible)
  const images = [...shadow.querySelectorAll<HTMLImageElement>("img")].filter(visible)
  const media = [...shadow.querySelectorAll<HTMLMediaElement>("video,audio")]
  const badges = [...shadow.querySelectorAll<HTMLElement>(".answer-result-badge")].filter(visible)
  const numbers = [...shadow.querySelectorAll<HTMLElement>(".og-choice-number,.fm-answer-index,.answer-index")].filter(visible)
  const text = normalize(native?.innerText || "")
  const answerText = choices.map(element => normalize(element.innerText))
  const textRuns = [...shadow.querySelectorAll<HTMLElement>(".q-text,.answer-title,.answer-text-fit")].filter(visible).map(element => {
    const range = document.createRange()
    range.selectNodeContents(element)
    const bounds = range.getBoundingClientRect()
    const container = element.closest('[data-v4-choice],[data-testid="tadazz-question-panel"]')
    const textNodes = document.createTreeWalker(element, NodeFilter.SHOW_TEXT)
    const ink: DOMRect[] = []
    while (textNodes.nextNode()) {
      if (!textNodes.currentNode.textContent?.trim()) continue
      range.selectNodeContents(textNodes.currentNode)
      ink.push(...range.getClientRects())
    }
    const inkBounds = ink.length ? { x: Math.min(...ink.map(box => box.x)), y: Math.min(...ink.map(box => box.y)), right: Math.max(...ink.map(box => box.right)), bottom: Math.max(...ink.map(box => box.bottom)) } : null
    return { text: normalize(element.innerText), rect: { x: bounds.x, y: bounds.y, width: bounds.width, height: bounds.height, right: bounds.right, bottom: bounds.bottom }, ink: inkBounds, container: container ? rect(container) : null }
  })
  return {
    snapshot, chapter, index, cardKind: card.kind,
    expected: { question: card.question, title: card.title, answers: card.answers || [], media: card.media, mediaUrl: card.mediaUrl, mediaType: card.mediaType, textOverlay: card.textOverlay },
    native: native ? { ready: native.dataset.previewReady, phase: native.dataset.previewPhase, index: native.dataset.previewChapterIndex, rect: rect(native), visible: visible(native), text } : null,
    theme: theme ? { id: theme.dataset.previewTheme, engine: theme.dataset.previewEngine, locale: theme.dataset.previewLocale, reducedMotion: theme.dataset.previewReducedMotion, number: theme.dataset.previewQuestionNumber, total: theme.dataset.previewQuestionTotal } : null,
    question: panel ? { text: normalize(panel.innerText), rect: rect(panel), visible: visible(panel) } : null,
    choices: choices.map((element, i) => ({ index: element.dataset.v4Choice, text: answerText[i], rect: rect(element), disabled: (element as HTMLButtonElement).disabled })),
    images: images.map(element => ({ src: element.currentSrc || element.src, complete: element.complete, width: element.naturalWidth, height: element.naturalHeight, rect: rect(element), alt: element.alt, choice: (element.closest("[data-v4-choice]") as HTMLElement | null)?.dataset.v4Choice })),
    renderedMedia: media.map(element => ({ kind: element.tagName.toLowerCase(), src: element.currentSrc || element.src, readyState: element.readyState, networkState: element.networkState, error: element.error?.code ?? null, duration: Number.isFinite(element.duration) ? element.duration : null, time: element.currentTime, paused: element.paused, ended: element.ended, muted: element.muted, volume: element.volume, visible: visible(element) })),
    badges: badges.map(element => ({ text: normalize(element.innerText), rect: rect(element) })),
    numbers: numbers.map(element => ({ text: normalize(element.innerText), rect: rect(element) })),
    fitOverflow: [...shadow.querySelectorAll<HTMLElement>('[data-fit-overflow="true"]')].filter(visible).map(element => ({ text: normalize(element.innerText), rect: rect(element) })),
    stageRect: rect(stage), textRuns,
    media: refs.map(element => ({ kind: element.tagName.toLowerCase(), src: element.currentSrc || element.src, paused: element.paused, ended: element.ended, muted: element.muted, volume: element.volume, time: element.currentTime, duration: Number.isFinite(element.duration) ? element.duration : null })),
    plays: plays.length, cues: cues.length, openings, disposals, notices, errors: [...errors],
  }
}
async function act(operation: string) {
  if (!session) throw new Error("No session")
  if (operation === "play") await session.play(signal())
  else if (operation === "pause") await session.pause()
  else if (operation === "replay") await session.replay(signal())
  else if (operation === "sound") await session.setSoundEnabled!(true, signal())
  else if (operation === "mute") await session.setSoundEnabled!(false, signal())
  else if (operation === "close") await dispose()
}
for (const name of ["play", "pause", "replay", "sound", "mute", "close"]) {
  document.getElementById(name)!.onclick = () => { void act(name).catch(fail) }
}
Object.assign(window, {
  fullPreviewQA: {
    get session() { return session }, get draft() { return draft },
    refs, plays, cues, errors, open, dispose, inspect, act,
    seek: async (index: number) => session!.seekChapter(session!.chapters[index].id, signal()),
    rapid: async (indices: number[]) => Promise.all(indices.map(index => session!.seekChapter(session!.chapters[index].id, signal()))),
    lifecycle: () => ({ openings, disposals, notices, rootChildren: stage.shadowRoot?.childElementCount ?? 0, activeMedia: refs.filter(element => !element.paused && !element.ended).length }),
  },
})
const params = new URL(location.href).searchParams
void open(params.get("game") || "great-guessoff", params.get("motion") === "reduced", params.get("locale") || "en").catch(fail)
