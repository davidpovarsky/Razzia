import { expect, test } from "@playwright/test"
import { mkdirSync, writeFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { createPackageFixture } from "../src/testkit/package-fixtures"
import { packageSha } from "../src/server/packages/archive"
import { registerSynthetic } from "./tds-site-fixture"

test("direct installed game links reuse the Studio catalog without admin actions", async ({
  page,
}, testInfo) => {
  const headers = await registerSynthetic(page)
  const fixture = createPackageFixture(
    "game",
    `tds-package-direct-${testInfo.project.name}-${Date.now()}`,
    "1.0.0",
  )
  // Seed the real isolated package API; the UI under test is the direct route.
  const uploaded = await page.request.post("/api/packages/uploads", {
    headers: {
      ...headers,
      "Idempotency-Key": crypto.randomUUID(),
      "Content-Type": "application/octet-stream",
    },
    data: fixture.bytes,
  })
  expect(uploaded.ok()).toBe(true)
  const receipt = (await uploaded.json()) as {
    uploadId: string
    sourceDigest: string
  }
  const upload = receipt.uploadId
  expect(
    (
      await page.request.post(`/api/packages/uploads/${upload}/build`, {
        headers,
      })
    ).ok(),
  ).toBe(true)

  const token = headers.Authorization.slice("Bearer ".length)
  const claims = JSON.parse(
    Buffer.from(token.split(".")[1], "base64url").toString(),
  ) as { sub: string }
  const job = fileURLToPath(
    new URL(
      `../.site-test-config/extensions/packages/${packageSha(claims.sub)}/jobs/${upload}/`,
      import.meta.url,
    ),
  )
  mkdirSync(job, { recursive: true })
  const output = Buffer.from("{}")
  writeFileSync(`${job}/bundle.json`, output)
  writeFileSync(
    `${job}/result.json`,
    JSON.stringify({
      sourceDigest: receipt.sourceDigest,
      outputDigest: packageSha(output),
      mediaValidated: true,
    }),
  )
  const readReceipt = async () =>
    (await (
      await page.request.get(`/api/packages/uploads/${upload}`, { headers })
    ).json()) as {
      phase: string
      revision: number
      manifest: { contents: Array<{ id: string; kind: string }> }
    }
  await expect
    .poll(async () => (await readReceipt()).phase)
    .toBe("preview-ready")
  const ready = await readReceipt()
  const installed = await page.request.post(
    `/api/packages/uploads/${upload}/install`,
    {
      headers,
      data: {
        expectedRevision: ready.revision,
        selected: ready.manifest.contents.map((item) => item.id),
        useClassicWhenThemeSkipped: false,
      },
    },
  )
  expect(installed.ok()).toBe(true)
  expect((await readReceipt()).phase).toBe("installed")

  // A direct game link is a catalog preview, not the package administration panel.
  const installedReceipt = (await (
    await page.request.get(`/api/packages/uploads/${upload}`, { headers })
  ).json()) as {
    revision: number
    manifest: { contents: Array<{ id: string; kind: string }> }
  }
  const gameId = installedReceipt.manifest.contents.find(
    (item) => item.kind === "game",
  )!.id
  const directPath = `/studio/package-preview/${upload}/${installedReceipt.revision}/${encodeURIComponent(gameId)}`
  const catalogRequests: string[] = []
  page.on("request", (request) => {
    if (new URL(request.url()).pathname === "/api/packages") {
      catalogRequests.push(request.url())
    }
  })
  await page.goto(directPath)
  const direct = page.getByTestId("package-direct-game")
  await expect(direct).toBeVisible()
  await expect(direct).toContainText(fixture.manifest.displayName)
  await expect(direct.getByTestId("package-open-games")).toHaveAttribute(
    "href",
    "/studio/games",
  )
  await expect(page.getByTestId("package-manager")).toHaveCount(0)
  await expect(page.getByTestId("package-install-selected")).toHaveCount(0)
  await expect(direct.locator("img.site-game-cover")).toBeVisible()
  expect(catalogRequests).toEqual([])
  for (const size of [
    { width: 390, height: 844 },
    { width: 820, height: 1180 },
    { width: 1280, height: 800 },
  ]) {
    await page.setViewportSize(size)
    await expect(direct).toBeVisible()
    await expect(direct.getByTestId("package-open-games")).toHaveCSS(
      "background-color",
      "rgb(231, 255, 55)",
    )
    const rect = await direct.boundingBox()
    expect(rect!.x).toBeGreaterThanOrEqual(0)
    expect(rect!.x + rect!.width).toBeLessThanOrEqual(size.width + 1)
    await page.screenshot({
      path: testInfo.outputPath(`direct-preview-${size.width}.png`),
    })
  }
  await page.goto(
    `/studio/package-preview/${upload}/${installedReceipt.revision + 1}/${encodeURIComponent(gameId)}`,
  )
  await expect(
    page.getByTestId("package-direct-status").getByRole("alert"),
  ).toBeVisible()
  await expect(page.getByTestId("package-direct-game")).toHaveCount(0)
})
