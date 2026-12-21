import { createServer } from "node:http"
import { readFile, writeFile } from "node:fs/promises"
import { chromium } from "@playwright/test"
import path from "node:path"
import { fileURLToPath } from "node:url"
const here = path.dirname(fileURLToPath(import.meta.url)),
  site =
    "/mnt/development/projects/tadazz-security-on592-assets-20261204-44c78323/site"
const selection = JSON.parse(
  await readFile(path.join(here, "background-selection.json"), "utf8"),
)
const rows = selection.items.map((item, index) => ({
  ...item,
  id: index,
  title: item.url.split("/").slice(-2).join(" / "),
}))
const server = createServer(async (req, res) => {
  const url = new URL(req.url, "http://127.0.0.1")

  if (!["GET", "HEAD"].includes(req.method)) {
    res.writeHead(405)
    res.end()

    return
  }

  if (url.pathname === "/") {
    res.writeHead(200, { "Content-Type": "text/html" })
    res.end(
      "<!doctype html><meta name=viewport content='width=device-width,initial-scale=1'><style>body{font:15px Arial;background:#eef0f6;margin:16px}main{display:grid;grid-template-columns:repeat(3,1fr);gap:16px}article{margin:0;background:white;border-radius:12px;overflow:hidden}img{width:100%;aspect-ratio:16/9;object-fit:cover;display:block}h2{font-size:15px;padding:0 12px}canvas{display:none}@media(max-width:600px){main{grid-template-columns:1fr}}</style><main>" +
        rows
          .map(
            (row) =>
              "<article><img src='" +
              row.url +
              "' alt=''><h2>" +
              row.id +
              " · " +
              row.title +
              "</h2></article>",
          )
          .join("") +
        "</main>",
    )

    return
  }

  const row = rows.find((item) => item.url === url.pathname)

  if (!row) {
    res.writeHead(404)
    res.end()

    return
  }

  res.writeHead(200, { "Content-Type": "image/png" })
  res.end(await readFile(path.join(site, url.pathname.slice(1))))
})
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve))
const browser = await chromium.launch({
  executablePath: "/opt/credit-monitor/browser/chrome",
  headless: true,
  args: ["--no-sandbox"],
})

try {
  const page = await browser.newPage({
    viewport: { width: 1440, height: 1100 },
  })
  await page.goto("http://127.0.0.1:" + server.address().port)
  await page.locator("img").evaluateAll(async (imgs) => {
    await Promise.all(imgs.map((img) => img.decode()))
  })
  const measured = await page.locator("img").evaluateAll((imgs) =>
    imgs.map((img) => {
      const canvas = document.createElement("canvas")
      canvas.width = 640
      canvas.height = 360
      const c = canvas.getContext("2d")
      c.drawImage(img, 0, 0, 640, 360)
      const data = c.getImageData(0, 0, 640, 360).data
      const linear = (value) => {
        const s = value / 255

        return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
      }
      let maximumLuminance = 0,
        rawMaximum = 0
      for (let i = 0; i < data.length; i += 4) {
        const raw =
          0.2126 * linear(data[i]) +
          0.7152 * linear(data[i + 1]) +
          0.0722 * linear(data[i + 2])
        const adjusted =
          0.2126 * linear(data[i] * 0.35) +
          0.7152 * linear(data[i + 1] * 0.35) +
          0.0722 * linear(data[i + 2] * 0.35)

        if (raw > rawMaximum) {
          rawMaximum = raw
        }

        if (adjusted > maximumLuminance) {
          maximumLuminance = adjusted
        }
      }

      return {
        url: new URL(img.src).pathname,
        naturalWidth: img.naturalWidth,
        naturalHeight: img.naturalHeight,
        rawWhiteContrastWorst: 1.05 / (rawMaximum + 0.05),
        withBlackScrim65PercentWorst: 1.05 / (maximumLuminance + 0.05),
      }
    }),
  )
  await page.screenshot({
    path: path.join(here, "background-contact-sheet.jpg"),
    fullPage: true,
  })
  await writeFile(
    path.join(here, "background-measurements.json"),
    JSON.stringify(
      {
        schema: 1,
        browser: browser.version(),
        method:
          "Raster sample at 640x360; worst-pixel white text contrast with a constant 65% black scrim; technical reference only, not a real projector test and not a change to game defaults.",
        items: measured,
        complete: true,
      },
      null,
      2,
    ) + "\n",
  )
  console.log(
    JSON.stringify({
      images: measured.length,
      minContrast: Math.min(
        ...measured.map((x) => x.withBlackScrim65PercentWorst),
      ),
    }),
  )
} finally {
  await browser.close()
  await new Promise((resolve) => server.close(resolve))
}
