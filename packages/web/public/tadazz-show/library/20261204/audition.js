const player = document.querySelector("audio")
const status = document.querySelector("#status")
const nowPlaying = document.querySelector("#now-playing")
const container = document.querySelector("#items")
let catalog = []
let selected = null
let attempt = 0
player.volume = 0.5
const stop = () => {
  attempt += 1
  status.textContent = "הנגינה נעצרה"
  player.pause()
  player.removeAttribute("src")
  player.load()
  selected = null
  nowPlaying.textContent = "בחרו קטע להאזנה"
}
document.querySelector("#stop").addEventListener("click", stop)
document.querySelector("#loop").addEventListener("change", (event) => { player.loop = event.target.checked })
window.addEventListener("pagehide", stop)
const format = (seconds) => {
  if (seconds === undefined) {
    return ""
  }

  if (seconds < 10) {
    return `${new Intl.NumberFormat("he", { maximumFractionDigits: 2 }).format(seconds)} שנ׳`
  }

  const rounded = Math.round(seconds)

  return `${Math.floor(rounded / 60)}:${String(rounded % 60).padStart(2, "0")}`
}
const render = (category) => {
  container.replaceChildren()
  const createPlaybackHandler = (item) => async () => {
    attempt += 1
    const currentAttempt = attempt
    player.pause()
    selected = item.id
    player.src = item.url
    nowPlaying.textContent = item.title
    status.textContent = "טוען…"

    try {
      await player.play()

      if (selected === item.id && currentAttempt === attempt) {
        status.textContent = "מנגן"
      }
    } catch {
      if (selected === item.id && currentAttempt === attempt) {
        status.textContent = "לא ניתן לנגן כרגע. נסו שוב."
      }
    }
  }

  for (const item of catalog.filter((entry) => entry.category === category)) {
    const card = document.createElement("article")
    card.dataset.item = item.id
    const title = document.createElement("h2")
    title.textContent = item.title
    title.dir = "auto"
    const detail = document.createElement("p")
    const { creator } = item
    const durationDetail = item.durationSeconds === undefined ? "" : ` · ${format(item.durationSeconds)}`
    detail.textContent = `${creator}${durationDetail}`
    detail.dir = "auto"
    const rights = document.createElement("p")
    rights.textContent = item.license === "CC0-1.0" ? "CC0 · מקור מאומת" : "יצירה מקורית של Tadazz"
    card.append(title, detail, rights)

    if (item.type === "image") {
      const image = document.createElement("img")
      image.src = item.url
      image.alt = item.title
      image.loading = "lazy"
      card.append(image)
    } else {
      const button = document.createElement("button")
      button.type = "button"
      button.className = "play"
      button.dataset.play = item.id
      button.textContent = "הפעלה מקדימה"
      button.setAttribute("aria-label", `הפעלה מקדימה: ${item.title}`)
      button.addEventListener("click", createPlaybackHandler(item))
      card.append(button)
    }

    if (item.sourcePage.startsWith("https://")) {
      const link = document.createElement("a")
      link.href = item.sourcePage
      link.target = "_blank"
      link.rel = "noopener noreferrer"
      link.textContent = "מקור ורישיון"
      card.append(link)
    }

    container.append(card)
  }
}
for (const button of document.querySelectorAll("[data-category]")) {
  button.addEventListener("click", () => {
    stop()
    for (const tab of document.querySelectorAll("[data-category]")) {
      tab.setAttribute("aria-pressed", String(tab === button))
    }
    status.textContent = ""
    render(button.dataset.category)
  })
}
player.addEventListener("ended", () => { status.textContent = "הקטע הסתיים" })
player.addEventListener("error", () => {
  if (selected !== null) {
    status.textContent = "לא ניתן לנגן כרגע. נסו שוב."
  }
})
fetch("./catalog.json").then((response) => {
  if (!response.ok) {
    throw new Error("Catalogue unavailable")
  }

  return response.json()
}).then((data) => {
  catalog = data.items
  render("music")
}).catch(() => { status.textContent = "לא ניתן לטעון את הספרייה כרגע." })
