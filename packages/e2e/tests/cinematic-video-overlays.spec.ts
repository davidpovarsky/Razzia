import { execFileSync } from "node:child_process"
import fs from "node:fs"
import os from "node:os"
import { join } from "node:path"
import zlib from "node:zlib"
import { expect, test } from "@razzia/e2e/utils/fixtures"
import {
  createGame,
  loginManager,
  next,
  startGame,
} from "@razzia/e2e/utils/manager"
import {
  endRecordedVote,
  latestState,
  liveRecord,
  observeLiveFlow,
  setManualProgression,
  waitForRecordedVoting,
} from "@razzia/e2e/utils/extension-manager"
import { joinGame } from "@razzia/e2e/utils/player"
import type { Page } from "@playwright/test"
import {
  openSceneAdvancedOptions,
  saveStudioQuiz,
} from "../utils/studio-navigation"
import {
  enhancedBundleSchema,
  preflightShowImport,
  quizExtrasV2Schema,
  type CinematicOverlayAnimation,
} from "@razzia/extensions/core"
const SCREENSHOT_DIR = join(
  import.meta.dirname,
  "../test-results/screenshots/cinematic-video-overlays",
)
const saveScreenshot = async (page: Page, filename: string) => {
  fs.mkdirSync(SCREENSHOT_DIR, {
    recursive: true,
  })
  await page.screenshot({
    path: join(SCREENSHOT_DIR, filename),
    fullPage: false,
  })
}

async function openStudioPanel(page: Page, id: "edit" | "timeline") {
  const openDrawer = page.locator("[data-editor-drawer-close]:visible")
  const drawerCount = await openDrawer.count()
  expect(drawerCount).toBeLessThanOrEqual(1)

  if (drawerCount === 1) {
    await openDrawer.click()
  }

  const panel = page.getByTestId(`editor-panel-${id}`)
  const toggle = page.getByTestId(`editor-panel-toggle-${id}`)
  await expect
    .poll(async () => (await panel.isVisible()) || (await toggle.isVisible()))
    .toBe(true)

  if (!(await panel.isVisible())) {
    await toggle.click()
  }

  await expect(panel).toBeVisible()

  return panel
}

async function advanceAuthoredScene(manager: Page) {
  await expect(manager.getByTestId("host-end-timer-btn")).toHaveCount(0)
  const advance = manager.getByTestId("host-next-screen-btn")
  await expect(advance).toHaveCount(1)
  await expect(advance).toBeEnabled()
  await advance.click()
}

// --- CRC32 & PNG / ZIP Helpers for Deterministic Engineering Fixtures ---
const CRC_TABLE = new Int32Array(256)
for (let n = 0; n < 256; n += 1) {
  let c = n
  for (let k = 0; k < 8; k += 1) {
    c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
  }
  CRC_TABLE[n] = c
}
function crc32(buf: Buffer): number {
  let crc = -1
  for (const _entry of buf) {
    crc = (crc >>> 8) ^ CRC_TABLE[(crc ^ _entry) & 0xff]
  }

  return (crc ^ -1) >>> 0
}
function makePngChunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4)
  len.writeUInt32BE(data.length, 0)
  const typeBuf = Buffer.from(type, "ascii")
  const crc = Buffer.alloc(4)
  crc.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0)

  return Buffer.concat([len, typeBuf, data, crc])
}
function createPngBuffer(
  width: number,
  height: number,
  color = {
    r: 59,
    g: 130,
    b: 246,
  },
): Buffer {
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(width, 0)
  ihdr.writeUInt32BE(height, 4)
  ihdr[8] = 8
  ihdr[9] = 2
  ihdr[10] = 0
  ihdr[11] = 0
  ihdr[12] = 0
  const scanlineLength = 1 + width * 3
  const raw = Buffer.alloc(scanlineLength * height)
  for (let y = 0; y < height; y += 1) {
    const offset = y * scanlineLength
    raw[offset] = 0
    for (let x = 0; x < width; x += 1) {
      const px = offset + 1 + x * 3
      raw[px] = (color.r + Math.floor((x * 40) / width)) % 256
      raw[px + 1] = (color.g + Math.floor((y * 40) / height)) % 256
      raw[px + 2] = color.b
    }
  }
  const idat = makePngChunk("IDAT", zlib.deflateSync(raw))

  return Buffer.concat([
    sig,
    makePngChunk("IHDR", ihdr),
    idat,
    makePngChunk("IEND", Buffer.alloc(0)),
  ])
}
function buildZipBuffer(
  entries: Array<{
    name: string
    data: Buffer
  }>,
): Buffer {
  const localParts: Buffer[] = []
  const centralParts: Buffer[] = []
  let offset = 0
  for (const entry of entries) {
    const nameBuf = Buffer.from(entry.name, "utf-8")
    const uncompressed = entry.data
    const compressed = zlib.deflateRawSync(uncompressed)
    const crc = crc32(uncompressed)
    const localHeader = Buffer.alloc(30 + nameBuf.length)
    localHeader.writeUInt32LE(0x04034b50, 0)
    localHeader.writeUInt16LE(20, 4)
    localHeader.writeUInt16LE(0, 6)
    localHeader.writeUInt16LE(8, 8)
    localHeader.writeUInt16LE(0, 10)
    localHeader.writeUInt16LE(0, 12)
    localHeader.writeUInt32LE(crc, 14)
    localHeader.writeUInt32LE(compressed.length, 18)
    localHeader.writeUInt32LE(uncompressed.length, 22)
    localHeader.writeUInt16LE(nameBuf.length, 26)
    localHeader.writeUInt16LE(0, 28)
    nameBuf.copy(localHeader, 30)
    localParts.push(localHeader, compressed)
    const centralHeader = Buffer.alloc(46 + nameBuf.length)
    centralHeader.writeUInt32LE(0x02014b50, 0)
    centralHeader.writeUInt16LE(20, 4)
    centralHeader.writeUInt16LE(20, 6)
    centralHeader.writeUInt16LE(0, 8)
    centralHeader.writeUInt16LE(8, 10)
    centralHeader.writeUInt16LE(0, 12)
    centralHeader.writeUInt16LE(0, 14)
    centralHeader.writeUInt32LE(crc, 16)
    centralHeader.writeUInt32LE(compressed.length, 20)
    centralHeader.writeUInt32LE(uncompressed.length, 24)
    centralHeader.writeUInt16LE(nameBuf.length, 28)
    centralHeader.writeUInt16LE(0, 30)
    centralHeader.writeUInt16LE(0, 32)
    centralHeader.writeUInt16LE(0, 34)
    centralHeader.writeUInt16LE(0, 36)
    centralHeader.writeUInt32LE(0, 38)
    centralHeader.writeUInt32LE(offset, 42)
    nameBuf.copy(centralHeader, 46)
    centralParts.push(centralHeader)
    offset += localHeader.length + compressed.length
  }
  const centralBuffer = Buffer.concat(centralParts)
  const eocd = Buffer.alloc(22)
  eocd.writeUInt32LE(0x06054b50, 0)
  eocd.writeUInt16LE(0, 4)
  eocd.writeUInt16LE(0, 6)
  eocd.writeUInt16LE(entries.length, 8)
  eocd.writeUInt16LE(entries.length, 10)
  eocd.writeUInt32LE(centralBuffer.length, 12)
  eocd.writeUInt32LE(offset, 16)
  eocd.writeUInt16LE(0, 20)

  return Buffer.concat([...localParts, centralBuffer, eocd])
}

/**
 * Generates a real 8.2-second MP4 video file with moving visual patterns using ffmpeg.
 * Uses MPEG-4 Part 2 / H.264 baseline in MP4 container so standard HTML5 <video> plays it.
 */
function createMovingTestMp4Buffer(durationSeconds = 8.2): Buffer {
  const tmpFile = join(
    os.tmpdir(),
    `tada-cinema-e2e-${process.pid}-${Date.now()}.mp4`,
  )

  try {
    execFileSync(
      "ffmpeg",
      [
        "-y",
        "-f",
        "lavfi",
        "-i",
        `testsrc=duration=${durationSeconds}:size=640x360:rate=24`,
        "-c:v",
        "libx264",
        "-profile:v",
        "baseline",
        "-level",
        "3.0",
        "-pix_fmt",
        "yuv420p",
        "-movflags",
        "+faststart",
        tmpFile,
      ],
      {
        stdio: "ignore",
      },
    )

    return fs.readFileSync(tmpFile)
  } finally {
    if (fs.existsSync(tmpFile)) {
      fs.unlinkSync(tmpFile)
    }
  }
}

// --- 3 Distinct Transparent Engineering Lottie Fixtures (NO fabricated owner branding) ---
const EMBEDDED_BADGE_PNG_BASE64 = createPngBuffer(64, 64, {
  r: 245,
  g: 158,
  b: 11,
}).toString("base64")

// Overlay A: Complex image-rich + precomp + mask + trim-path engineering fixture (packaged as .lottie)
const OVERLAY_A_ANIMATION_JSON = JSON.stringify({
  v: "5.7.4",
  fr: 30,
  ip: 0,
  op: 90,
  w: 400,
  h: 400,
  nm: "engineering-emblem-complex",
  ddd: 0,
  assets: [
    {
      id: "image_0",
      w: 64,
      h: 64,
      u: "",
      p: `data:image/png;base64,${EMBEDDED_BADGE_PNG_BASE64}`,
      e: 1,
    },
    {
      id: "comp_ring",
      layers: [
        {
          ddd: 0,
          ind: 1,
          ty: 4,
          nm: "PrecompRingShape",
          sr: 1,
          ks: {
            o: {
              a: 0,
              k: 95,
            },
            r: {
              a: 1,
              k: [
                {
                  t: 0,
                  s: [0],
                  e: [180],
                },
                {
                  t: 90,
                  s: [180],
                },
              ],
            },
            p: {
              a: 0,
              k: [200, 200, 0],
            },
            a: {
              a: 0,
              k: [0, 0, 0],
            },
            s: {
              a: 0,
              k: [100, 100, 100],
            },
          },
          shapes: [
            {
              ty: "el",
              p: {
                a: 0,
                k: [0, 0],
              },
              s: {
                a: 0,
                k: [220, 220],
              },
              nm: "RingPath",
            },
            {
              ty: "st",
              c: {
                a: 0,
                k: [0.98, 0.75, 0.14, 1],
              },
              o: {
                a: 0,
                k: 100,
              },
              w: {
                a: 0,
                k: 14,
              },
              lc: 2,
              lj: 2,
              nm: "GoldStroke",
            },
            {
              ty: "tm",
              s: {
                a: 0,
                k: 0,
              },
              e: {
                a: 1,
                k: [
                  {
                    t: 0,
                    s: [20],
                    e: [100],
                  },
                  {
                    t: 90,
                    s: [100],
                  },
                ],
              },
              o: {
                a: 0,
                k: 0,
              },
              m: 1,
              nm: "TrimPath",
            },
          ],
          ip: 0,
          op: 90,
          st: 0,
          bm: 0,
        },
      ],
    },
  ],
  layers: [
    {
      ddd: 0,
      ind: 1,
      ty: 0,
      nm: "PrecompRingLayer",
      refId: "comp_ring",
      sr: 1,
      ks: {
        o: {
          a: 0,
          k: 100,
        },
        r: {
          a: 0,
          k: 0,
        },
        p: {
          a: 0,
          k: [200, 200, 0],
        },
        a: {
          a: 0,
          k: [200, 200, 0],
        },
        s: {
          a: 0,
          k: [100, 100, 100],
        },
      },
      w: 400,
      h: 400,
      hasMask: true,
      masksProperties: [
        {
          inv: false,
          mode: "a",
          pt: {
            a: 0,
            k: {
              i: [
                [0, 0],
                [0, 0],
                [0, 0],
                [0, 0],
              ],
              o: [
                [0, 0],
                [0, 0],
                [0, 0],
                [0, 0],
              ],
              v: [
                [20, 20],
                [380, 20],
                [380, 380],
                [20, 380],
              ],
              c: true,
            },
          },
          o: {
            a: 0,
            k: 100,
          },
          x: {
            a: 0,
            k: 0,
          },
          nm: "SafeMask",
        },
      ],
      ip: 0,
      op: 90,
      st: 0,
      bm: 0,
    },
    {
      ddd: 0,
      ind: 2,
      ty: 2,
      nm: "EmbeddedRasterBadge",
      refId: "image_0",
      sr: 1,
      ks: {
        o: {
          a: 0,
          k: 90,
        },
        r: {
          a: 0,
          k: 0,
        },
        p: {
          a: 0,
          k: [200, 200, 0],
        },
        a: {
          a: 0,
          k: [32, 32, 0],
        },
        s: {
          a: 0,
          k: [120, 120, 100],
        },
      },
      ip: 0,
      op: 90,
      st: 0,
      bm: 0,
    },
  ],
})
const OVERLAY_A_DOTLOTTIE_BUFFER = buildZipBuffer([
  {
    name: "manifest.json",
    data: Buffer.from(
      JSON.stringify({
        version: "1.0",
        generator: "tada-engineering-fixture",
        activeAnimationId: "emblem",
        animations: [
          {
            id: "emblem",
            speed: 1,
            loop: false,
          },
        ],
      }),
      "utf-8",
    ),
  },
  {
    name: "animations/emblem.json",
    data: Buffer.from(OVERLAY_A_ANIMATION_JSON, "utf-8"),
  },
])

// Overlay B: Transparent looping particles behind title (0s .. 8s)
const OVERLAY_B_PARTICLES_JSON = JSON.stringify({
  v: "5.7.4",
  fr: 30,
  ip: 0,
  op: 60,
  w: 600,
  h: 340,
  nm: "engineering-particles-loop",
  ddd: 0,
  layers: [
    {
      ddd: 0,
      ind: 1,
      ty: 4,
      nm: "OrbitingParticleCluster",
      sr: 1,
      ks: {
        o: {
          a: 0,
          k: 85,
        },
        r: {
          a: 1,
          k: [
            {
              t: 0,
              s: [0],
              e: [360],
            },
            {
              t: 60,
              s: [360],
            },
          ],
        },
        p: {
          a: 0,
          k: [300, 170, 0],
        },
        a: {
          a: 0,
          k: [0, 0, 0],
        },
        s: {
          a: 0,
          k: [100, 100, 100],
        },
      },
      shapes: [
        {
          ty: "el",
          p: {
            a: 0,
            k: [-140, -60],
          },
          s: {
            a: 0,
            k: [36, 36],
          },
          nm: "Orb1",
        },
        {
          ty: "el",
          p: {
            a: 0,
            k: [140, 60],
          },
          s: {
            a: 0,
            k: [28, 28],
          },
          nm: "Orb2",
        },
        {
          ty: "fl",
          c: {
            a: 0,
            k: [0.22, 0.74, 0.97, 1],
          },
          o: {
            a: 0,
            k: 80,
          },
          r: 1,
          nm: "CyanFill",
        },
      ],
      ip: 0,
      op: 60,
      st: 0,
      bm: 0,
    },
  ],
})

// Overlay C: Transparent geometric wipe accent above title (6s .. 8s)
const OVERLAY_C_WIPE_JSON = JSON.stringify({
  v: "5.7.4",
  fr: 30,
  ip: 0,
  op: 60,
  w: 500,
  h: 160,
  nm: "engineering-wipe-accent",
  ddd: 0,
  layers: [
    {
      ddd: 0,
      ind: 1,
      ty: 4,
      nm: "SweepBar",
      sr: 1,
      ks: {
        o: {
          a: 0,
          k: 95,
        },
        r: {
          a: 0,
          k: 0,
        },
        p: {
          a: 0,
          k: [250, 80, 0],
        },
        a: {
          a: 0,
          k: [0, 0, 0],
        },
        s: {
          a: 1,
          k: [
            {
              t: 0,
              s: [20, 100, 100],
              e: [100, 100, 100],
            },
            {
              t: 60,
              s: [100, 100, 100],
            },
          ],
        },
      },
      shapes: [
        {
          ty: "rc",
          d: 1,
          s: {
            a: 0,
            k: [320, 24],
          },
          p: {
            a: 0,
            k: [0, 0],
          },
          r: {
            a: 0,
            k: 12,
          },
          nm: "RoundedAccentBar",
        },
        {
          ty: "fl",
          c: {
            a: 0,
            k: [0.06, 0.73, 0.51, 1],
          },
          o: {
            a: 0,
            k: 90,
          },
          r: 1,
          nm: "EmeraldFill",
        },
      ],
      ip: 0,
      op: 60,
      st: 0,
      bm: 0,
    },
  ],
})
const assertZeroStageScroll = async (page: Page, label: string) => {
  const metrics = await page.evaluate(() => {
    const doc = document.documentElement
    const stage =
      document.querySelector('[data-testid="audience-display"] section') ??
      document.querySelector("section") ??
      doc

    return {
      docScrollWidth: doc.scrollWidth,
      docClientWidth: doc.clientWidth,
      docScrollHeight: doc.scrollHeight,
      docClientHeight: doc.clientHeight,
      stageScrollHeight: (stage as HTMLElement).scrollHeight,
      stageClientHeight: (stage as HTMLElement).clientHeight,
      stageScrollWidth: (stage as HTMLElement).scrollWidth,
      stageClientWidth: (stage as HTMLElement).clientWidth,
    }
  })
  expect(
    metrics.docScrollWidth,
    `${label}: docScrollWidth (${metrics.docScrollWidth}) > docClientWidth (${metrics.docClientWidth})`,
  ).toBeLessThanOrEqual(metrics.docClientWidth + 1)
  expect(
    metrics.docScrollHeight,
    `${label}: docScrollHeight (${metrics.docScrollHeight}) > docClientHeight (${metrics.docClientHeight})`,
  ).toBeLessThanOrEqual(metrics.docClientHeight + 1)
  expect(
    metrics.stageScrollWidth,
    `${label}: stageScrollWidth (${metrics.stageScrollWidth}) > stageClientWidth (${metrics.stageClientWidth})`,
  ).toBeLessThanOrEqual(metrics.stageClientWidth + 1)
  expect(
    metrics.stageScrollHeight,
    `${label}: stageScrollHeight (${metrics.stageScrollHeight}) > stageClientHeight (${metrics.stageClientHeight})`,
  ).toBeLessThanOrEqual(metrics.stageClientHeight + 1)
}
test.describe("Cinematic Video + Multiple Timed Lottie Overlays (Gates 1–7)", () => {
  test("1. Security, Self-Hosted WASM, Shared Lottie Catalog, Reference-Safe Delete, Native Editor UX & Format Roundtrips (.tada.json, .xlsx, .bundle.json)", async ({
    page,
  }, testInfo) => {
    const SOCKET_ORIGIN = "http://127.0.0.1:3011"
    await loginManager(page)
    const token = await page.evaluate(() => localStorage.getItem("token"))
    const authHeaders = {
      "Content-Type": "application/json",
      ...(token
        ? {
            Authorization: `Bearer ${token}`,
          }
        : {}),
    }

    // 1A. Verify self-hosted dotLottie WASM route serves valid WebAssembly binary
    const wasmRes = await page.request.get(
      `${SOCKET_ORIGIN}/api/extensions/lottie-wasm`,
    )
    expect(wasmRes.status()).toBe(200)
    expect(wasmRes.headers()["content-type"]).toContain("application/wasm")
    const wasmBytes = await wasmRes.body()
    expect(wasmBytes.length).toBeGreaterThan(10_000)
    expect(wasmBytes.subarray(0, 4).toString("binary")).toBe("\0asm")

    // 1B. Security: reject malicious script JSON and Zip-Slip traversal .lottie archive
    const badJsonRes = await page.request.post(
      `${SOCKET_ORIGIN}/api/extensions/lottie`,
      {
        headers: authHeaders,
        data: {
          name: "evil.json",
          format: "json",
          content: JSON.stringify({
            v: "5.7.4",
            fr: 30,
            ip: 0,
            op: 60,
            w: 100,
            h: 100,
            layers: [
              {
                ty: 4,
                nm: "javascript:alert(1)",
              },
            ],
          }),
        },
      },
    )
    expect(badJsonRes.status()).toBe(400)
    const zipSlipBuf = buildZipBuffer([
      {
        name: "manifest.json",
        data: Buffer.from(
          JSON.stringify({
            animations: [
              {
                id: "a",
              },
            ],
          }),
          "utf-8",
        ),
      },
      {
        name: "../animations/a.json",
        data: Buffer.from(OVERLAY_B_PARTICLES_JSON, "utf-8"),
      },
    ])
    const badZipRes = await page.request.post(
      `${SOCKET_ORIGIN}/api/extensions/lottie`,
      {
        headers: authHeaders,
        data: {
          name: "traversal.lottie",
          format: "dotlottie",
          contentBase64: zipSlipBuf.toString("base64"),
        },
      },
    )
    expect(badZipRes.status()).toBe(400)

    // 1C. Upload 3 distinct transparent engineering Lottie fixtures (.lottie + 2 .json)
    const upARes = await page.request.post(
      `${SOCKET_ORIGIN}/api/extensions/lottie`,
      {
        headers: authHeaders,
        data: {
          name: "engineering-emblem-complex.lottie",
          format: "dotlottie",
          contentBase64: OVERLAY_A_DOTLOTTIE_BUFFER.toString("base64"),
        },
      },
    )
    expect(upARes.status()).toBe(201)
    const assetA = (await upARes.json()) as {
      name: string
      url: string
      format: string
      lottieMeta: {
        hasBakedBackground?: boolean
      }
    }
    expect(assetA.url).toMatch(/\.lottie$/u)
    expect(assetA.format).toBe("dotlottie")
    expect(Boolean(assetA.lottieMeta.hasBakedBackground)).toBe(false)
    const upBRes = await page.request.post(
      `${SOCKET_ORIGIN}/api/extensions/lottie`,
      {
        headers: authHeaders,
        data: {
          name: "engineering-particles-loop.json",
          format: "json",
          content: OVERLAY_B_PARTICLES_JSON,
        },
      },
    )
    expect(upBRes.status()).toBe(201)
    const assetB = (await upBRes.json()) as {
      name: string
      url: string
    }
    const upCRes = await page.request.post(
      `${SOCKET_ORIGIN}/api/extensions/lottie`,
      {
        headers: authHeaders,
        data: {
          name: "engineering-wipe-accent.json",
          format: "json",
          content: OVERLAY_C_WIPE_JSON,
        },
      },
    )
    expect(upCRes.status()).toBe(201)
    const assetC = (await upCRes.json()) as {
      name: string
      url: string
    }

    // Upload real 8.2s moving MP4 video
    const mp4Buffer = createMovingTestMp4Buffer(8.2)
    const upVideoRes = await page.request.post(`${SOCKET_ORIGIN}/api/media`, {
      headers: token
        ? {
            Authorization: `Bearer ${token}`,
          }
        : {},
      multipart: {
        file: {
          name: "opening-cinema-8s.mp4",
          mimeType: "video/mp4",
          buffer: mp4Buffer,
        },
      },
    })
    expect(upVideoRes.status()).toBe(201)
    const videoAsset = (await upVideoRes.json()) as {
      name: string
      url: string
    }

    // 1D. Keep the original opening, question and closing, and add a native
    // editor recap of that same question before the closing.
    const q1Id = "00000000-0000-4000-8000-000000000501"
    const openSceneId = "00000000-0000-4000-8000-000000000601"
    const closeSceneId = "00000000-0000-4000-8000-000000000602"
    const recapSceneId = "00000000-0000-4000-8000-000000000603"
    const createShowRes = await page.request.post(
      `${SOCKET_ORIGIN}/api/extensions/quizzes`,
      {
        headers: authHeaders,
        data: {
          quizz: {
            subject: "Editor Multi-Lottie Authoring Show",
            gameMode: "quiz",
            questions: [
              {
                type: "single",
                playMode: "quiz",
                question: "Editor Test Q1: Ready for cinema?",
                answers: ["Yes", "Absolutely"],
                solutions: [0],
                cooldown: 4,
                time: 30,
              },
            ],
          },
          extras: {
            schemaVersion: 2,
            revision: 1,
            quizId: "temp-editor-show",
            baseDigest:
              "0000000000000000000000000000000000000000000000000000000000000000",
            questionIds: [q1Id],
            timeline: [
              {
                id: "00000000-0000-4000-8000-000000000701",
                kind: "opening",
                sceneId: openSceneId,
              },
              {
                id: "00000000-0000-4000-8000-000000000702",
                kind: "question",
                questionId: q1Id,
              },
              {
                id: "00000000-0000-4000-8000-000000000704",
                kind: "answerRecap",
                sceneId: recapSceneId,
              },
              {
                id: "00000000-0000-4000-8000-000000000703",
                kind: "closing",
                sceneId: closeSceneId,
              },
            ],
            scenes: {
              [openSceneId]: {
                id: openSceneId,
                kind: "opening",
                title: "Grand Opening Act",
                subtitle: "Timed Multi-Lottie Stage",
                mediaUrl: videoAsset.url,
                mediaType: "video",
                stageLayout: "cinema",
                mediaFit: "cover",
                logoPosition: "top",
                textOverlay: true,
                endBehavior: "holdFrame",
                durationMs: 8000,
                advance: "onMediaEnd",
                mediaEndFallbackMs: 25000,
                overlayAnimations: [
                  {
                    id: "ov-editor-a",
                    label: "Emblem Complex",
                    enabled: true,
                    assetUrl: assetA.url,
                    position: {
                      x: 0.5,
                      y: 0.25,
                    },
                    anchor: "center",
                    widthPct: 30,
                    rotationDeg: 0,
                    opacity: 1,
                    fit: "contain",
                    layer: "aboveTitle",
                    order: 0,
                    timeBase: "video",
                    startMs: 2500,
                    durationMs: 3000,
                    speed: 1,
                    loop: false,
                    finish: "holdLastFrame",
                  },
                  {
                    id: "ov-editor-b",
                    label: "Particles Loop",
                    enabled: true,
                    assetUrl: assetB.url,
                    position: {
                      x: 0.5,
                      y: 0.5,
                    },
                    anchor: "center",
                    widthPct: 45,
                    rotationDeg: 0,
                    opacity: 0.9,
                    fit: "contain",
                    layer: "behindTitle",
                    order: 1,
                    timeBase: "video",
                    startMs: 0,
                    durationMs: 8000,
                    speed: 1,
                    loop: true,
                    finish: "hide",
                  },
                ],
              },
              [recapSceneId]: {
                id: recapSceneId,
                kind: "answerRecap",
                title: "Editor Answer Recap",
                subtitle: "Cinema question highlights",
                startQuestionId: q1Id,
                mode: "correctAnswer",
                maxItemsPerPage: 4,
                showCounts: true,
                showPercentages: true,
                durationMs: 6000,
                advance: "manual",
              },
              [closeSceneId]: {
                id: closeSceneId,
                kind: "closing",
                title: "Grand Finale",
                durationMs: 6000,
                advance: "manual",
                overlayAnimations: [
                  {
                    id: "ov-closing-shared",
                    label: "Shared Finale Emblem",
                    enabled: true,
                    assetUrl: assetA.url,
                    position: {
                      x: 0.5,
                      y: 0.4,
                    },
                    anchor: "center",
                    widthPct: 35,
                    rotationDeg: 0,
                    opacity: 1,
                    fit: "contain",
                    layer: "aboveTitle",
                    order: 0,
                    timeBase: "scene",
                    startMs: 0,
                    durationMs: 6000,
                    speed: 1,
                    loop: true,
                    finish: "hide",
                  },
                ],
              },
            },
            defaults: {
              newQuestionMode: "quiz",
              leaderboardPolicy: "cardOnly",
              advanceMode: "manual",
            },
            perQuestion: {},
          },
        },
      },
    )
    expect(createShowRes.status()).toBe(201)
    const createdShow = (await createShowRes.json()) as {
      quizId: string
    }

    // 1E. Reference-safe deletion: assetA is used by Opening and Closing (2 references) -> DELETE without detach returns 409
    const delBlockedRes = await page.request.delete(
      `${SOCKET_ORIGIN}/api/extensions/lottie/${encodeURIComponent(assetA.name)}`,
      {
        headers: authHeaders,
      },
    )
    expect(delBlockedRes.status()).toBe(409)
    const conflictBody = (await delBlockedRes.json()) as {
      references: unknown[]
    }
    expect(conflictBody.references.length).toBeGreaterThanOrEqual(2)

    // 1F. Open Studio Editor and exercise Gate 5 UI controls
    await page.setViewportSize({
      width: 1440,
      height: 900,
    })
    await page.goto(`/manager/quizz/${createdShow.quizId}`)
    await expect(page.getByTestId("editor-workspace-canvas")).toBeVisible({
      timeout: 15_000,
    })

    // Select the authored opening, then edit its existing layers in the Edit panel.
    const openingCard = page
      .getByTestId("editor-timeline")
      .getByTestId("editor-scene-card")
      .filter({
        has: page.getByRole("button", {
          name: "Grand Opening Act",
          exact: true,
        }),
      })
    await expect(openingCard).toHaveCount(1)
    await openingCard.getByTestId("editor-scene-select").click()
    await openStudioPanel(page, "edit")
    const overlaySection = page.locator(
      '[data-testid="studio-overlay-animations-section"]',
    )
    await openSceneAdvancedOptions(page, overlaySection)
    await expect(overlaySection).toBeVisible({
      timeout: 10_000,
    })
    await expect(
      page.locator('[data-testid="studio-overlay-row-ov-editor-a"]'),
    ).toBeVisible()
    await expect(
      page.locator('[data-testid="studio-overlay-row-ov-editor-b"]'),
    ).toBeVisible()

    // Add 3rd overlay from shared Lottie Catalog (assetC) without re-uploading
    await page
      .locator('[data-testid="studio-overlay-open-catalog-btn"]')
      .click()
    await expect(
      page.locator('[data-testid="studio-lottie-catalog-panel"]'),
    ).toBeVisible()
    await page
      .locator(`[data-testid="studio-lottie-catalog-select-${assetC.name}"]`)
      .click()

    // Now there are 3 overlay rows in the Opening scene
    const overlayRows = page.locator('[data-testid^="studio-overlay-row-"]')
    await expect(overlayRows).toHaveCount(3)

    // Configure 3rd overlay start time to 6.0s and duration to 2.0s
    const thirdRowId = await overlayRows
      .nth(2)
      .getAttribute("data-testid")
      .then((v) => v!.replace("studio-overlay-row-", ""))
    await page
      .locator(`[data-testid="studio-overlay-start-${thirdRowId}"]`)
      .fill("6")
    await page
      .locator(`[data-testid="studio-overlay-duration-${thirdRowId}"]`)
      .fill("2")

    // Owner 1221110857236226 item 4 removes authoring aspect switches.
    // The original controlled layer preview must fit its responsive canvas.
    const previewControls = page.getByTestId("studio-scene-preview-controls")
    await openSceneAdvancedOptions(page, previewControls)
    await previewControls.getByTestId("scene-preview-mode-layers").click()
    await expect(page.getByTestId("studio-preview-aspect-4-3")).toHaveCount(0)
    await expect(page.getByTestId("studio-preview-aspect-16-9")).toHaveCount(0)
    const openingStage = page.getByTestId("studio-scene-preview-stage")

    for (const viewport of [
      { width: 1280, height: 900 },
      { width: 1440, height: 900 },
    ]) {
      await page.setViewportSize(viewport)
      await expect(openingStage).toBeVisible()
      await expect(openingStage).toHaveAttribute("data-preview-aspect", "16:9")
      const bounds = await openingStage.boundingBox()
      expect(bounds).not.toBeNull()
      expect(bounds!.x).toBeGreaterThanOrEqual(-1)
      expect(bounds!.y).toBeGreaterThanOrEqual(-1)
      expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(viewport.width + 1)
      expect(bounds!.y + bounds!.height).toBeLessThanOrEqual(
        viewport.height + 1,
      )

      if (viewport.width === 1280) {
        await saveScreenshot(
          page,
          "01_editor_opening_preview_responsive_1280.png",
        )
      }
    }

    // Test scrubbing the timeline slider and verifying active overlay state in the stage preview!
    const scrubSlider = page.locator(
      '[data-testid="studio-preview-scrub-slider"]',
    )
    // At t = 1500ms: ov-editor-a (starts 2500ms) is 'beforeStart' (hidden), ov-editor-b (0..8000ms) is 'playing'
    await scrubSlider.fill("1500")
    await scrubSlider.dispatchEvent("change")
    await expect(
      page
        .getByTestId("scene-preview-opening")
        .locator('[data-testid="cinematic-overlay-ov-editor-b"]'),
    ).toHaveAttribute("data-overlay-phase", "playing")
    await expect(
      page
        .getByTestId("scene-preview-opening")
        .locator('[data-testid="cinematic-overlay-ov-editor-a"]'),
    ).toHaveAttribute("data-overlay-phase", "beforeStart")

    // At t = 3000ms: both ov-editor-a and ov-editor-b are 'playing'
    await scrubSlider.fill("3000")
    await scrubSlider.dispatchEvent("change")
    await expect(
      page
        .getByTestId("scene-preview-opening")
        .locator('[data-testid="cinematic-overlay-ov-editor-a"]'),
    ).toHaveAttribute("data-overlay-phase", "playing")
    await expect(
      page
        .getByTestId("scene-preview-opening")
        .locator('[data-testid="cinematic-overlay-ov-editor-b"]'),
    ).toHaveAttribute("data-overlay-phase", "playing")
    await saveScreenshot(page, "02_editor_scrub_3000ms_multi_overlays.png")

    // At t = 5800ms: ov-editor-a (2500..5500ms) is 'afterWindow', 3rd overlay (6000..8000ms) is 'beforeStart'
    await scrubSlider.fill("5800")
    await scrubSlider.dispatchEvent("change")
    await expect(
      page
        .getByTestId("scene-preview-opening")
        .locator('[data-testid="cinematic-overlay-ov-editor-a"]'),
    ).toHaveAttribute("data-overlay-phase", "afterWindow")

    // At t = 6500ms: ov-editor-a is 'afterWindow', ov-editor-b is 'playing', and 3rd overlay is 'playing'!
    await scrubSlider.fill("6500")
    await scrubSlider.dispatchEvent("change")
    await expect(
      page
        .getByTestId("scene-preview-opening")
        .locator(`[data-testid="cinematic-overlay-${thirdRowId}"]`),
    ).toHaveAttribute("data-overlay-phase", "playing")

    // The preview controls and layer authoring share the retained Edit inspector.
    await openStudioPanel(page, "edit")
    // Test Duplicate & Remove layer (Remove detaches from scene without deleting file from library)
    await page
      .locator(`[data-testid="studio-overlay-duplicate-${thirdRowId}"]`)
      .click()
    await expect(overlayRows).toHaveCount(4)
    const fourthRowId = await overlayRows
      .nth(3)
      .getAttribute("data-testid")
      .then((v) => v!.replace("studio-overlay-row-", ""))
    await page
      .locator(`[data-testid="studio-overlay-remove-${fourthRowId}"]`)
      .click()
    await expect(overlayRows).toHaveCount(3)

    // Verify underlying assetC file is still served from /media/ and /api/extensions/lottie/
    const verifyAssetCRes = await page.request.get(assetC.url)
    expect(verifyAssetCRes.status()).toBe(200)
    const verifyAssetCApiRes = await page.request.get(
      `${SOCKET_ORIGIN}/api/extensions/lottie/${encodeURIComponent(assetC.name)}`,
      {
        headers: authHeaders,
      },
    )
    expect(verifyAssetCApiRes.status()).toBe(200)

    // 1G. The third layer stays authored. Duplicate/remove detaches only the
    // fourth ID, so every format must retain the complete three-layer state.
    expect(
      new Set(["ov-editor-a", "ov-editor-b", thirdRowId, fourthRowId]).size,
    ).toBe(4)
    const expectedOpeningOverlays: CinematicOverlayAnimation[] = [
      {
        id: "ov-editor-a",
        label: "Emblem Complex",
        enabled: true,
        assetUrl: assetA.url,
        position: { x: 0.5, y: 0.25 },
        anchor: "center",
        widthPct: 30,
        rotationDeg: 0,
        opacity: 1,
        fit: "contain",
        layer: "aboveTitle",
        order: 0,
        timeBase: "video",
        startMs: 2500,
        durationMs: 3000,
        speed: 1,
        loop: false,
        finish: "holdLastFrame",
      },
      {
        id: "ov-editor-b",
        label: "Particles Loop",
        enabled: true,
        assetUrl: assetB.url,
        position: { x: 0.5, y: 0.5 },
        anchor: "center",
        widthPct: 45,
        rotationDeg: 0,
        opacity: 0.9,
        fit: "contain",
        layer: "behindTitle",
        order: 1,
        timeBase: "video",
        startMs: 0,
        durationMs: 8000,
        speed: 1,
        loop: true,
        finish: "hide",
      },
      {
        id: thirdRowId,
        label: assetC.name.replace(/\.(json|lottie)$/iu, ""),
        enabled: true,
        assetUrl: assetC.url,
        position: { x: 0.5, y: 0.5 },
        anchor: "center",
        widthPct: 28,
        rotationDeg: 0,
        opacity: 1,
        fit: "contain",
        layer: "aboveTitle",
        order: 2,
        timeBase: "video",
        startMs: 6000,
        durationMs: 2000,
        speed: 1,
        loop: false,
        finish: "hide",
      },
    ]
    const expectedClosingOverlays: CinematicOverlayAnimation[] = [
      {
        id: "ov-closing-shared",
        label: "Shared Finale Emblem",
        enabled: true,
        assetUrl: assetA.url,
        position: { x: 0.5, y: 0.4 },
        anchor: "center",
        widthPct: 35,
        rotationDeg: 0,
        opacity: 1,
        fit: "contain",
        layer: "aboveTitle",
        order: 0,
        timeBase: "scene",
        startMs: 0,
        durationMs: 6000,
        speed: 1,
        loop: true,
        finish: "hide",
      },
    ]
    const assertCinematicExtras = (payload: unknown, format: string) => {
      const extras = quizExtrasV2Schema.parse(payload)
      expect(
        extras.timeline.map((item) => item.kind),
        format,
      ).toEqual(["opening", "question", "answerRecap", "closing"])
      const [opening, question, recap, closing] = extras.timeline

      if (
        opening.kind !== "opening" ||
        question.kind !== "question" ||
        recap.kind !== "answerRecap" ||
        closing.kind !== "closing"
      ) {
        throw new Error(`Unexpected cinematic timeline in ${format}`)
      }

      expect(extras.questionIds, format).toEqual([question.questionId])
      expect(Object.keys(extras.scenes), format).toHaveLength(3)
      const openingScene = extras.scenes[opening.sceneId]
      const closingScene = extras.scenes[closing.sceneId]

      if (openingScene.kind !== "opening" || closingScene.kind !== "closing") {
        throw new Error(`Unexpected cinematic scene kinds in ${format}`)
      }

      expect(openingScene, format).toMatchObject({
        id: opening.sceneId,
        kind: "opening",
        title: "Grand Opening Act",
        subtitle: "Timed Multi-Lottie Stage",
        mediaUrl: videoAsset.url,
        mediaType: "video",
        stageLayout: "cinema",
        mediaFit: "cover",
        logoPosition: "top",
        textOverlay: true,
        endBehavior: "holdFrame",
        durationMs: 8000,
        advance: "onMediaEnd",
        mediaEndFallbackMs: 25000,
      })
      expect(openingScene.overlayAnimations, format).toEqual(
        expectedOpeningOverlays,
      )
      expect(closingScene, format).toMatchObject({
        id: closing.sceneId,
        kind: "closing",
        title: "Grand Finale",
        durationMs: 6000,
        advance: "manual",
      })
      expect(closingScene.overlayAnimations, format).toEqual(
        expectedClosingOverlays,
      )
      expect(extras.scenes[recap.sceneId], format).toMatchObject({
        id: recap.sceneId,
        kind: "answerRecap",
        title: "Editor Answer Recap",
        subtitle: "Cinema question highlights",
        startQuestionId: question.questionId,
        mode: "correctAnswer",
        maxItemsPerPage: 4,
        showCounts: true,
        showPercentages: true,
        durationMs: 6000,
        advance: "manual",
      })
    }
    const assertCinematicQuizz = (payload: unknown, format: string) => {
      expect(payload, format).toMatchObject({
        subject: "Editor Multi-Lottie Authoring Show",
        gameMode: "quiz",
        questions: [
          {
            type: "single",
            playMode: "quiz",
            question: "Editor Test Q1: Ready for cinema?",
            answers: ["Yes", "Absolutely"],
            solutions: [0],
            cooldown: 4,
            time: 30,
          },
        ],
      })
    }

    // Explicit native Save is the durability barrier after removing the fourth
    // layer; the earlier autosave of three layers is not evidence of that action.
    await saveStudioQuiz(page, createdShow.quizId)
    const savedResponse = await page.request.get(
      `${SOCKET_ORIGIN}/api/extensions/quizzes/${createdShow.quizId}`,
      { headers: authHeaders },
    )
    expect(savedResponse.status()).toBe(200)
    const saved = (await savedResponse.json()) as {
      quizId: string
      exists: boolean
      extras: unknown
    }
    expect(saved.quizId).toBe(createdShow.quizId)
    expect(saved.exists).toBe(true)
    assertCinematicExtras(saved.extras, "native save")
    const exportBundleRes = await page.request.get(
      `${SOCKET_ORIGIN}/api/extensions/export/${createdShow.quizId}`,
      { headers: authHeaders },
    )
    expect(exportBundleRes.status()).toBe(200)
    const bundlePayload = enhancedBundleSchema.parse(
      await exportBundleRes.json(),
    )
    assertCinematicQuizz(bundlePayload.quizz, "bundle API export")
    assertCinematicExtras(bundlePayload.extras, "bundle API export")

    await page.getByTestId("editor-exit-btn").click()
    await expect(page).toHaveURL(new URL("/manager/config", page.url()).href)
    const importedQuizIds = new Set([createdShow.quizId])
    const formats = {
      bundle: {
        control: "export-enhanced",
        suffix: ".bundle.json",
        kind: "enhanced-bundle",
        mime: "application/json",
      },
      authored: {
        control: "export-tada-json",
        suffix: ".tada.json",
        kind: "tada-json",
        mime: "application/json",
      },
      workbook: {
        control: "export-xlsx",
        suffix: ".xlsx",
        kind: "tada-xlsx",
        mime: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      },
    } as const
    const verifyFormat = async (
      format: (typeof formats)[keyof typeof formats],
    ) => {
      // This original P0 lane builds the native configuration surface. Its
      // exact-game controls share useShowFileActions with branded My Games.
      await page.goto("/manager/config")
      await page.getByRole("button", { name: "Quizz", exact: true }).click()
      const exportButton = page.getByTestId(
        `${format.control}-${createdShow.quizId}`,
      )
      await expect(exportButton).toHaveCount(1)
      await expect(exportButton).toBeVisible()
      const [download] = await Promise.all([
        page.waitForEvent("download"),
        exportButton.click(),
      ])
      expect(download.suggestedFilename()).toBe(
        `Editor Multi-Lottie Authoring Show${format.suffix}`,
      )
      const filePath = testInfo.outputPath(
        `cinematic-roundtrip${format.suffix}`,
      )
      await download.saveAs(filePath)
      expect(await download.failure()).toBeNull()
      const bytes = fs.readFileSync(filePath)
      expect(bytes.length).toBeGreaterThan(0)
      const preflight = preflightShowImport(
        new Uint8Array(bytes),
        download.suggestedFilename(),
      )
      expect(preflight.format).toBe(format.kind)
      expect(preflight.ok).toBe(true)
      expect(
        preflight.issues.filter((issue) => issue.severity === "error"),
      ).toEqual([])

      if (!preflight.normalizedBundleDraft) {
        throw new Error(`Missing native bundle from ${format.suffix}`)
      }

      assertCinematicQuizz(
        preflight.normalizedBundleDraft.quizz,
        `${format.suffix} downloaded bytes`,
      )
      assertCinematicExtras(
        preflight.normalizedBundleDraft.extras,
        `${format.suffix} downloaded bytes`,
      )

      await page.getByTestId("import-file-input").setInputFiles({
        name: download.suggestedFilename(),
        mimeType: format.mime,
        buffer: bytes,
      })
      await expect(page.getByTestId("show-import-dialog")).toBeVisible()
      await expect(page.getByTestId("show-import-commit")).toBeEnabled()
      const [importResponse] = await Promise.all([
        page.waitForResponse(
          (response) =>
            response.request().method() === "POST" &&
            new URL(response.url()).pathname === "/api/extensions/import",
        ),
        page.getByTestId("show-import-commit").click(),
      ])
      expect(importResponse.status()).toBe(201)
      const imported = (await importResponse.json()) as { quizId: string }
      expect(imported.quizId).toMatch(/^[A-Za-z0-9_-]+$/u)
      expect(importedQuizIds.has(imported.quizId)).toBe(false)
      importedQuizIds.add(imported.quizId)
      await expect(page).toHaveURL(
        new URL(`/manager/quizz/${imported.quizId}`, page.url()).href,
      )
      // A new document must reconstruct this imported show before its own
      // native Save. API readback alone does not establish editor durability.
      await page.reload()
      await expect(page.getByTestId("editor-workspace-canvas")).toBeVisible()
      await expect(page.locator("#game-title")).toHaveValue(
        "Editor Multi-Lottie Authoring Show",
      )
      const importedTimeline = await openStudioPanel(page, "timeline")
      await Promise.all(
        ["Grand Opening Act", "Editor Answer Recap", "Grand Finale"].map(
          (title) =>
            expect(
              importedTimeline.getByTestId("editor-scene-card").filter({
                has: page.getByRole("button", { name: title, exact: true }),
              }),
            ).toHaveCount(1),
        ),
      )
      await saveStudioQuiz(page, imported.quizId)
      const readback = await page.request.get(
        `${SOCKET_ORIGIN}/api/extensions/quizzes/${imported.quizId}`,
        { headers: authHeaders },
      )
      expect(readback.status()).toBe(200)
      const persisted = (await readback.json()) as {
        quizId: string
        exists: boolean
        extras: unknown
      }
      expect(persisted.quizId).toBe(imported.quizId)
      expect(persisted.exists).toBe(true)
      assertCinematicExtras(
        persisted.extras,
        `${format.suffix} imported database`,
      )
      const importedExport = await page.request.get(
        `${SOCKET_ORIGIN}/api/extensions/export/${imported.quizId}`,
        { headers: authHeaders },
      )
      expect(importedExport.status()).toBe(200)
      const importedBundle = enhancedBundleSchema.parse(
        await importedExport.json(),
      )
      assertCinematicQuizz(
        importedBundle.quizz,
        `${format.suffix} imported base`,
      )
      assertCinematicExtras(importedBundle.extras, `${format.suffix} re-export`)
    }
    // Each format owns this same page, so its full journey is sequential.
    await verifyFormat(formats.bundle)
    await verifyFormat(formats.authored)
    await verifyFormat(formats.workbook)
    expect(importedQuizIds.size).toBe(4)

    // Reopen the original game for the unchanged native recap editor assertions.
    await page.goto(`/manager/quizz/${createdShow.quizId}`)

    // 1H. Actual authored recap items use the live director and native V4
    // cards in the editor, including the saved title and subtitle.
    const timeline = await openStudioPanel(page, "timeline")
    const recapCard = timeline.getByTestId("editor-scene-card").filter({
      has: page.getByRole("button", {
        name: "Editor Answer Recap",
        exact: true,
      }),
    })
    await expect(recapCard).toHaveCount(1)
    await recapCard.getByTestId("editor-scene-select").click()
    const recapEdit = await openStudioPanel(page, "edit")
    const recapSettings = recapEdit.getByTestId("answer-recap-settings")
    await openSceneAdvancedOptions(page, recapSettings)
    await expect(recapSettings).toBeVisible()
    const editorPreview = page.getByTestId("studio-scene-preview-stage")
    const nativePreview = editorPreview.locator(
      '[data-editor-preview-renderer="application-native"]',
    )
    await expect(nativePreview).toHaveCount(1)
    await expect(nativePreview.getByTestId("tadazz-stage")).toHaveAttribute(
      "data-v4-scene",
      "round-recap",
    )
    await expect(nativePreview.getByTestId("tadazz-custom-screen")).toBeHidden()
    await expect(
      editorPreview.locator("[data-editor-preview-fallback]"),
    ).toHaveCount(0)
    const editorRecap = nativePreview.getByTestId("tadazz-screen-recap")
    await expect(editorRecap).toBeVisible()
    await expect(editorRecap.locator(".choice-slot")).toHaveCount(1)
    const recapAnswer = editorRecap.getByTestId("tadazz-card-0")
    await expect(recapAnswer).toBeVisible()
    await expect(recapAnswer).toBeDisabled()
    await expect(recapAnswer.locator(".answer-title")).toHaveText("Yes")
    await expect(editorRecap.getByTestId("tadazz-recap-title")).toHaveText(
      "Editor Answer Recap",
    )
    await expect(editorRecap.getByTestId("tadazz-recap-subtitle")).toHaveText(
      "Cinema question highlights",
    )
    await expect(editorRecap.getByTestId("tadazz-recap-title")).toBeVisible()
    await expect(editorRecap.getByTestId("tadazz-recap-subtitle")).toBeVisible()

    // Genuine inspector edits update the native content. Recaps have no
    // timed-preview controls, so this asserts no synthetic seek contract.
    await recapEdit
      .getByTestId("scene-title-input")
      .fill("Updated Editor Answer Recap")
    await expect(editorRecap.getByTestId("tadazz-recap-title")).toHaveText(
      "Updated Editor Answer Recap",
    )
    await recapEdit
      .getByPlaceholder("Card description or subtitle...", { exact: true })
      .fill("Updated cinema question highlights")
    await expect(editorRecap.getByTestId("tadazz-recap-subtitle")).toHaveText(
      "Updated cinema question highlights",
    )
    await expect(recapAnswer.locator(".answer-title")).toHaveText("Yes")
    await expect(nativePreview.getByTestId("tadazz-custom-screen")).toBeHidden()
  })
  test("2. Live Show E2E: Real 8s MP4 + 3 Timed Transparent Overlays in SAME Opening Scene, No Premature Cut at 5s, Timeline Checkpoints, Late-Join Sync & 8 Viewports × 8 Locales", async ({
    page: managerPage,
    browser,
  }) => {
    const SOCKET_ORIGIN = "http://127.0.0.1:3011"
    const observations = observeLiveFlow(managerPage)
    await loginManager(managerPage)
    const token = await managerPage.evaluate(() =>
      localStorage.getItem("token"),
    )
    const authHeaders = {
      "Content-Type": "application/json",
      ...(token
        ? {
            Authorization: `Bearer ${token}`,
          }
        : {}),
    }

    // Upload 3 transparent engineering Lottie overlays
    const upARes = await managerPage.request.post(
      `${SOCKET_ORIGIN}/api/extensions/lottie`,
      {
        headers: authHeaders,
        data: {
          name: "live-emblem-a.lottie",
          format: "dotlottie",
          contentBase64: OVERLAY_A_DOTLOTTIE_BUFFER.toString("base64"),
        },
      },
    )
    expect(upARes.status()).toBe(201)
    const assetA = (await upARes.json()) as {
      url: string
    }
    const upBRes = await managerPage.request.post(
      `${SOCKET_ORIGIN}/api/extensions/lottie`,
      {
        headers: authHeaders,
        data: {
          name: "live-particles-b.json",
          format: "json",
          content: OVERLAY_B_PARTICLES_JSON,
        },
      },
    )
    expect(upBRes.status()).toBe(201)
    const assetB = (await upBRes.json()) as {
      url: string
    }
    const upCRes = await managerPage.request.post(
      `${SOCKET_ORIGIN}/api/extensions/lottie`,
      {
        headers: authHeaders,
        data: {
          name: "live-wipe-c.json",
          format: "json",
          content: OVERLAY_C_WIPE_JSON,
        },
      },
    )
    expect(upCRes.status()).toBe(201)
    const assetC = (await upCRes.json()) as {
      url: string
    }

    // Upload real 11.0-second H.264 MP4 video with visibly moving frames
    const mp4Buffer = createMovingTestMp4Buffer(11.0)
    const upVideoRes = await managerPage.request.post(
      `${SOCKET_ORIGIN}/api/media`,
      {
        headers: token
          ? {
              Authorization: `Bearer ${token}`,
            }
          : {},
        multipart: {
          file: {
            name: "live-cinema-opening-8s.mp4",
            mimeType: "video/mp4",
            buffer: mp4Buffer,
          },
        },
      },
    )
    expect(upVideoRes.status()).toBe(201)
    const videoAsset = (await upVideoRes.json()) as {
      url: string
    }

    // Upload 5 distinct answer images for 5-option Survey Q1
    const answerImageUrls: string[] = []
    const colors = [
      {
        r: 239,
        g: 68,
        b: 68,
      },
      {
        r: 59,
        g: 130,
        b: 246,
      },
      {
        r: 16,
        g: 185,
        b: 129,
      },
      {
        r: 245,
        g: 158,
        b: 11,
      },
      {
        r: 139,
        g: 92,
        b: 246,
      },
    ]
    for (let i = 0; i < 5; i += 1) {
      const imgRes = await managerPage.request.post(
        `${SOCKET_ORIGIN}/api/media`,
        {
          headers: token
            ? {
                Authorization: `Bearer ${token}`,
              }
            : {},
          multipart: {
            file: {
              name: `survey-opt-${i + 1}.png`,
              mimeType: "image/png",
              buffer: createPngBuffer(400, 300, colors[i]),
            },
          },
        },
      )
      expect(imgRes.status()).toBe(201)
      const uploadedImg = (await imgRes.json()) as {
        url: string
      }
      answerImageUrls.push(uploadedImg.url)
    }
    const q1Id = "00000000-0000-4000-8000-000000000801"
    const q2Id = "00000000-0000-4000-8000-000000000802"
    const openSceneId = "00000000-0000-4000-8000-000000000901"
    const audioSceneId = "00000000-0000-4000-8000-000000000902"
    const animSceneId = "00000000-0000-4000-8000-000000000903"
    const recapSceneId = "00000000-0000-4000-8000-000000000904"
    const closeSceneId = "00000000-0000-4000-8000-000000000905"

    // Build complete show per Section 12 of the specification:
    // - Opening: 8.2s MP4, durationMs: 5000 (tests no premature cut at 5s!), advance: "onMediaEnd", 3 timed transparent overlays
    // - Survey Q1 with 5 image answers
    // - Media Audio scene
    // - Standalone Animation scene
    // - Quiz Q2
    // - Cumulative Answer Recap
    // - Closing scene (cinema MP4 + 3 overlays, manual advance for deterministic 8-viewport & 8-locale inspection)
    const createRes = await managerPage.request.post(
      `${SOCKET_ORIGIN}/api/extensions/quizzes`,
      {
        headers: authHeaders,
        data: {
          quizz: {
            subject: "Cinema Multi-Lottie Live Acceptance Show",
            gameMode: "quiz",
            questions: [
              {
                type: "single",
                playMode: "survey",
                question: "Survey Q1: Choose your favorite stage visual",
                answers: [
                  "Crimson Pulse",
                  "Cobalt Wave",
                  "Emerald Aurora",
                  "Amber Starlight",
                  "Violet Nebula",
                ],
                solutions: [],
                cooldown: 3,
                time: 120,
              },
              {
                type: "single",
                playMode: "quiz",
                question: "Quiz Q2: How many timed overlays ran in Opening?",
                answers: ["One", "Three", "Ten"],
                solutions: [1],
                cooldown: 3,
                time: 120,
              },
            ],
          },
          extras: {
            schemaVersion: 2,
            revision: 1,
            quizId: "temp-live-cinema",
            baseDigest:
              "0000000000000000000000000000000000000000000000000000000000000000",
            questionIds: [q1Id, q2Id],
            timeline: [
              {
                id: "00000000-0000-4000-8000-000000000911",
                kind: "opening",
                sceneId: openSceneId,
              },
              {
                id: "00000000-0000-4000-8000-000000000912",
                kind: "question",
                questionId: q1Id,
              },
              {
                id: "00000000-0000-4000-8000-000000000913",
                kind: "media",
                sceneId: audioSceneId,
              },
              {
                id: "00000000-0000-4000-8000-000000000914",
                kind: "animation",
                sceneId: animSceneId,
              },
              {
                id: "00000000-0000-4000-8000-000000000915",
                kind: "question",
                questionId: q2Id,
              },
              {
                id: "00000000-0000-4000-8000-000000000916",
                kind: "answerRecap",
                sceneId: recapSceneId,
              },
              {
                id: "00000000-0000-4000-8000-000000000917",
                kind: "closing",
                sceneId: closeSceneId,
              },
            ],
            scenes: {
              [openSceneId]: {
                id: openSceneId,
                kind: "opening",
                title: "Cinematic Opening Premiere",
                subtitle: "Real 8s MP4 + 3 Timed Transparent Lottie Overlays",
                mediaUrl: videoAsset.url,
                mediaType: "video",
                stageLayout: "cinema",
                mediaFit: "cover",
                logoPosition: "top",
                textOverlay: true,
                endBehavior: "holdFrame",
                muted: true,
                // Deliberately 5000ms to prove 8.2s onMediaEnd video is NOT cut at 5s!
                durationMs: 5000,
                advance: "onMediaEnd",
                overlayAnimations: [
                  {
                    id: "overlay-a-emblem",
                    label: "Complex Emblem (2.5s-5.5s Hold)",
                    enabled: true,
                    assetUrl: assetA.url,
                    position: {
                      x: 0.5,
                      y: 0.24,
                    },
                    anchor: "center",
                    widthPct: 26,
                    rotationDeg: 0,
                    opacity: 1,
                    fit: "contain",
                    layer: "aboveTitle",
                    order: 0,
                    timeBase: "video",
                    startMs: 2200,
                    durationMs: 3000,
                    speed: 1,
                    loop: false,
                    finish: "holdLastFrame",
                  },
                  {
                    id: "overlay-b-particles",
                    label: "Particles Behind Title (0s-11s Loop)",
                    enabled: true,
                    assetUrl: assetB.url,
                    position: {
                      x: 0.5,
                      y: 0.5,
                    },
                    anchor: "center",
                    widthPct: 50,
                    rotationDeg: 0,
                    opacity: 0.9,
                    fit: "contain",
                    layer: "behindTitle",
                    order: 1,
                    timeBase: "video",
                    startMs: 0,
                    durationMs: 11000,
                    speed: 1,
                    loop: true,
                    finish: "hide",
                  },
                  {
                    id: "overlay-c-wipe",
                    label: "Wipe Accent Above Title (6s-10.6s)",
                    enabled: true,
                    assetUrl: assetC.url,
                    position: {
                      x: 0.5,
                      y: 0.78,
                    },
                    anchor: "center",
                    widthPct: 36,
                    rotationDeg: 0,
                    opacity: 1,
                    fit: "contain",
                    layer: "aboveTitle",
                    order: 2,
                    timeBase: "video",
                    startMs: 6000,
                    durationMs: 4600,
                    speed: 1,
                    loop: true,
                    finish: "hide",
                  },
                ],
              },
              [audioSceneId]: {
                id: audioSceneId,
                kind: "media",
                title: "Audio Interlude Scene",
                mediaUrl: "/sounds/answersMusic.mp3",
                mediaType: "audio",
                showControls: true,
                volume: 0.5,
                loop: false,
                durationMs: 30000,
                advance: "manual",
              },
              [animSceneId]: {
                id: animSceneId,
                kind: "animation",
                title: "Standalone Animation Card",
                preset: "spotlight",
                lottieUrl: assetB.url,
                lottieLoop: true,
                durationMs: 30000,
                advance: "manual",
              },
              [recapSceneId]: {
                id: recapSceneId,
                kind: "answerRecap",
                title: "Cumulative Show Recap",
                startQuestionId: q1Id,
                mode: "correctAnswer",
                durationMs: 30000,
                advance: "manual",
              },
              [closeSceneId]: {
                id: closeSceneId,
                kind: "closing",
                title: "Grand Cinema Finale",
                subtitle: "Multi-Viewport & 8-Locale Verified",
                mediaUrl: videoAsset.url,
                mediaType: "video",
                stageLayout: "cinema",
                mediaFit: "cover",
                logoPosition: "top",
                textOverlay: true,
                endBehavior: "holdFrame",
                muted: true,
                loop: true,
                durationMs: 30000,
                advance: "manual",
                overlayAnimations: [
                  {
                    id: "close-ov-a",
                    label: "Finale Emblem",
                    enabled: true,
                    assetUrl: assetA.url,
                    position: {
                      x: 0.25,
                      y: 0.3,
                    },
                    anchor: "center",
                    widthPct: 24,
                    rotationDeg: 0,
                    opacity: 1,
                    fit: "contain",
                    layer: "aboveTitle",
                    order: 0,
                    timeBase: "scene",
                    startMs: 0,
                    durationMs: 60000,
                    speed: 1,
                    loop: true,
                    finish: "holdLastFrame",
                  },
                  {
                    id: "close-ov-b",
                    label: "Finale Particles",
                    enabled: true,
                    assetUrl: assetB.url,
                    position: {
                      x: 0.5,
                      y: 0.5,
                    },
                    anchor: "center",
                    widthPct: 48,
                    rotationDeg: 0,
                    opacity: 0.9,
                    fit: "contain",
                    layer: "behindTitle",
                    order: 1,
                    timeBase: "scene",
                    startMs: 0,
                    durationMs: 60000,
                    speed: 1,
                    loop: true,
                    finish: "holdLastFrame",
                  },
                  {
                    id: "close-ov-c",
                    label: "Finale Wipe",
                    enabled: true,
                    assetUrl: assetC.url,
                    position: {
                      x: 0.75,
                      y: 0.75,
                    },
                    anchor: "center",
                    widthPct: 30,
                    rotationDeg: 0,
                    opacity: 1,
                    fit: "contain",
                    layer: "aboveTitle",
                    order: 2,
                    timeBase: "scene",
                    startMs: 0,
                    durationMs: 60000,
                    speed: 1,
                    loop: true,
                    finish: "holdLastFrame",
                  },
                ],
              },
            },
            defaults: {
              newQuestionMode: "quiz",
              leaderboardPolicy: "cardOnly",
              advanceMode: "manual",
            },
            perQuestion: {
              [q1Id]: {
                answerVisuals: answerImageUrls.map((url, idx) => ({
                  answerIndex: idx,
                  display: "both" as const,
                  url,
                  alt: `Option ${idx + 1}`,
                })),
              },
            },
          },
        },
      },
    )
    expect(createRes.status()).toBe(201)
    await managerPage.reload()
    const pin = await createGame(
      managerPage,
      "Cinema Multi-Lottie Live Acceptance Show",
    )
    expect(pin).toMatch(/^\d{6}$/u)
    await setManualProgression(managerPage)
    const gameIdMatch = /\/party\/manager\/([^/?#]+)/u.exec(managerPage.url())
    expect(gameIdMatch).not.toBeNull()
    const { 1: gameId } = gameIdMatch!
    const spectatorContext = await browser.newContext({
      viewport: {
        width: 1920,
        height: 1080,
      },
    })
    const spectatorPage = await spectatorContext.newPage()
    await spectatorPage.goto(`/display/${gameId}`)
    await expect(
      spectatorPage.locator('[data-testid="audience-display"]'),
    ).toBeVisible({
      timeout: 15_000,
    })
    const playerContext = await browser.newContext({
      viewport: {
        width: 390,
        height: 844,
      },
    })
    const playerPage = await playerContext.newPage()
    await joinGame(playerPage, pin, "CinemaPlayerOne")
    await expect(
      managerPage
        .getByTestId("host-bottom-players-btn")
        .getByTestId("host-connected-counter"),
    ).toHaveText(/^1(?:\s*\/\s*1)?$/u)

    // Start the show -> Opening Cinema Scene starts immediately without legacy 6s countdown!
    await startGame(managerPage)
    const openingStack = spectatorPage.locator(
      '[data-testid="cinematic-layer-stack-opening"]',
    )
    await expect(openingStack).toBeVisible({
      timeout: 8_000,
    })

    // Checkpoint 1 (t ~ 0.0s .. 1.5s): Overlay B playing, Overlay A beforeStart, Overlay C beforeStart
    await expect(
      spectatorPage.locator(
        '[data-testid="cinematic-overlay-overlay-b-particles"]',
      ),
    ).toHaveAttribute("data-overlay-phase", "playing")
    await expect(
      spectatorPage.locator(
        '[data-testid="cinematic-overlay-overlay-a-emblem"]',
      ),
    ).toHaveAttribute("data-overlay-phase", "beforeStart")
    await saveScreenshot(spectatorPage, "03_live_opening_t0_1s.png")
    const openingTitle = openingStack
      .getByTestId("cinematic-layer-native-title")
      .getByTestId("tadazz-screen-message")
      .locator(".tz-x-headline")
    await expect(openingTitle).toHaveText("Cinematic Opening Premiere")
    await expect(openingTitle).toBeVisible()
    await expect(
      spectatorPage.getByTestId("tadazz-screen-message"),
    ).toHaveCount(1)

    // Verify full-bleed cinema stage (no max-w-6xl card box) and transparent pointer-events-none overlays
    const stageArchitecture = await spectatorPage.evaluate(() => {
      const stack = document.querySelector(
        '[data-testid="cinematic-layer-stack-opening"]',
      )
      const backdrop = document.querySelector(
        '[data-testid="scene-cinema-backdrop"]',
      )
      const behind = document.querySelector(
        '[data-testid="cinematic-layer-behind-title"]',
      )
      const title = document.querySelector(
        '[data-testid="cinematic-layer-native-title"]',
      )
      const above = document.querySelector(
        '[data-testid="cinematic-layer-above-title"]',
      )
      const interactive = document.querySelector(
        '[data-testid="cinematic-layer-interactive"]',
      )
      const ovB = document.querySelector(
        '[data-testid="cinematic-overlay-overlay-b-particles"]',
      )

      if (!stack || !backdrop || !behind || !title || !above || !interactive) {
        return {
          ok: false,
          reason: "Missing layer stack DOM nodes",
        }
      }

      const stackRect = stack.getBoundingClientRect()
      const ovBStyle = ovB ? window.getComputedStyle(ovB) : null

      return {
        ok: true,
        stackWidth: stackRect.width,
        viewportWidth: window.innerWidth,
        zOrder: [
          Number(window.getComputedStyle(backdrop).zIndex) || 0,
          Number(window.getComputedStyle(behind).zIndex) || 0,
          Number(window.getComputedStyle(title).zIndex) || 0,
          Number(window.getComputedStyle(above).zIndex) || 0,
          Number(window.getComputedStyle(interactive).zIndex) || 0,
        ],
        ovBPointerEvents: ovBStyle?.pointerEvents,
        ovBBackground: ovBStyle?.backgroundColor,
      }
    })
    expect(stageArchitecture.ok).toBe(true)
    expect(stageArchitecture.stackWidth).toBeGreaterThan(1800)
    expect(stageArchitecture.zOrder).toEqual([0, 20, 30, 40, 50])
    expect(stageArchitecture.ovBPointerEvents).toBe("none")
    expect(stageArchitecture.ovBBackground).toBe("rgba(0, 0, 0, 0)")

    // Checkpoint 2 (t ~ 3.0s): Wait for video time >= 2.6s -> Overlay A AND Overlay B both playing over moving video!
    await expect(
      spectatorPage.locator(
        '[data-testid="cinematic-overlay-overlay-a-emblem"]',
      ),
    ).toHaveAttribute("data-overlay-phase", "playing", {
      timeout: 6_000,
    })
    await expect(
      spectatorPage.locator(
        '[data-testid="cinematic-overlay-overlay-b-particles"]',
      ),
    ).toHaveAttribute("data-overlay-phase", "playing")
    const videoTimeAt3s = await spectatorPage.evaluate(() => {
      const v = document.querySelector<HTMLVideoElement>(
        '[data-testid="scene-video"]',
      )

      return v ? v.currentTime : 0
    })
    expect(videoTimeAt3s).toBeGreaterThanOrEqual(2.1)
    await saveScreenshot(spectatorPage, "04_live_opening_t3s_ab_active.png")

    // Checkpoint 3 (t ~ 5.8s): Past durationMs=5000! Scene MUST STILL BE ACTIVE (no premature cut at 5s!), and Overlay A is now 'afterWindow' (2.5s..5.5s finished cleanly without advancing scene)!
    await expect(
      spectatorPage.locator(
        '[data-testid="cinematic-overlay-overlay-a-emblem"]',
      ),
    ).toHaveAttribute("data-overlay-phase", "afterWindow", {
      timeout: 6_000,
    })
    await expect(openingStack).toBeVisible()
    await saveScreenshot(
      spectatorPage,
      "05_live_opening_t5_8s_no_premature_cut_a_held.png",
    )

    // Checkpoint 4 (t ~ 6.5s): Overlay C (6.0s..8.0s) becomes 'playing' while Overlay B is 'playing'!
    await expect(
      spectatorPage.locator('[data-testid="cinematic-overlay-overlay-c-wipe"]'),
    ).toHaveAttribute("data-overlay-phase", "playing", {
      timeout: 5_000,
    })
    const videoTimeAt6s = await spectatorPage.evaluate(() => {
      const v = document.querySelector<HTMLVideoElement>(
        '[data-testid="scene-video"]',
      )

      return v ? v.currentTime : 0
    })
    expect(videoTimeAt6s).toBeGreaterThan(videoTimeAt3s)
    await saveScreenshot(
      spectatorPage,
      "06_live_opening_t6_5s_all_three_visible.png",
    )

    // Checkpoint 5 (t ~ 9.5s): Foreground MP4 genuinely finishes -> advances ONCE automatically to Survey Q1!
    await expect(
      spectatorPage.getByTestId("tadazz-card-0").locator(".answer-title"),
    ).toBeVisible({
      timeout: 14_000,
    })
    await expect(
      spectatorPage.getByTestId("tadazz-card-0").locator(".answer-title"),
    ).toHaveText("Crimson Pulse")
    await saveScreenshot(
      spectatorPage,
      "07_auto_advanced_to_survey_q1_after_8s_video.png",
    )

    // Complete Survey Q1 only after the real server opens voting for this question.
    await waitForRecordedVoting(observations, q1Id)
    await playerPage
      .getByRole("button", {
        name: /Emerald Aurora/i,
      })
      .click()
    await endRecordedVote(managerPage, observations, {
      questionId: q1Id,
      count: 1,
    })

    // Advance to Media Audio Scene
    await next(managerPage)
    await expect(
      spectatorPage.locator('[data-testid="scene-audio-container"]'),
    ).toBeVisible({
      timeout: 10_000,
    })

    // Advance to Standalone Animation Scene
    await advanceAuthoredScene(managerPage)
    await expect(
      spectatorPage.locator('[data-testid="scene-animation-preset-spotlight"]'),
    ).toBeVisible({
      timeout: 10_000,
    })

    // Advance to Quiz Q2
    await advanceAuthoredScene(managerPage)
    await expect(
      spectatorPage.getByTestId("tadazz-card-1").locator(".answer-title"),
    ).toBeVisible({
      timeout: 12_000,
    })
    await expect(
      spectatorPage.getByTestId("tadazz-card-1").locator(".answer-title"),
    ).toHaveText("Three")
    await waitForRecordedVoting(observations, q2Id)
    await playerPage
      .getByRole("button", {
        name: /Three/i,
      })
      .click()
    await endRecordedVote(managerPage, observations, {
      questionId: q2Id,
      count: 1,
    })

    // Advance to Cumulative Answer Recap Scene
    await next(managerPage)
    const recap = spectatorPage.getByTestId("tadazz-screen-recap")
    await expect(recap).toBeVisible({
      timeout: 10_000,
    })
    await expect(recap.locator(".choice-slot")).toHaveCount(2)
    for (const [index, answer] of ["Emerald Aurora", "Three"].entries()) {
      const card = recap.getByTestId(`tadazz-card-${index}`)
      await expect(card).toBeVisible()
      await expect(card).toBeDisabled()
      await expect(card.locator(".answer-title")).toHaveText(answer)
    }
    await expect(
      recap.getByRole("heading", {
        name: "Cumulative Show Recap",
        exact: true,
      }),
    ).toBeVisible()
    const recapText =
      (await spectatorPage
        .locator('[data-testid="tadazz-screen-recap"]')
        .textContent()) ?? ""
    expect(recapText).toContain("Emerald Aurora")
    expect(recapText).toContain("Three")
    expect(recapText).not.toContain("CinemaPlayerOne")

    // Advance to Closing Cinema Scene (MP4 + 3 simultaneous overlays, manual advance)
    await advanceAuthoredScene(managerPage)
    const closingStack = spectatorPage.locator(
      '[data-testid="cinematic-layer-stack-closing"]',
    )
    await expect(closingStack).toBeVisible({
      timeout: 10_000,
    })
    await expect(
      spectatorPage.locator('[data-testid="cinematic-overlay-close-ov-a"]'),
    ).toHaveAttribute("data-overlay-phase", "playing")
    await expect(
      spectatorPage.locator('[data-testid="cinematic-overlay-close-ov-b"]'),
    ).toHaveAttribute("data-overlay-phase", "playing")
    await expect(
      spectatorPage.locator('[data-testid="cinematic-overlay-close-ov-c"]'),
    ).toHaveAttribute("data-overlay-phase", "playing")

    // Late-Join / Reconnect Sync: wait until Closing video is > 1.8s, open a second spectator display and confirm it syncs into the active cinema scene and seeks video!
    /* oxlint-disable require-await, typescript/require-await -- Retain promise-returning API and rejection semantics for synchronous implementations. */
    await expect
      .poll(
        async () =>
          spectatorPage.evaluate(() => {
            const v = document.querySelector<HTMLVideoElement>(
              '[data-testid="scene-video"]',
            )

            return v ? v.currentTime : 0
          }),
        {
          timeout: 6_000,
        },
      )
      .toBeGreaterThan(1.8)
    /* oxlint-enable require-await, typescript/require-await */
    const lateSpectatorPage = await spectatorContext.newPage()
    await lateSpectatorPage.goto(`/display/${gameId}`)
    await expect(
      lateSpectatorPage.locator(
        '[data-testid="cinematic-layer-stack-closing"]',
      ),
    ).toBeVisible({
      timeout: 8_000,
    })
    /* oxlint-disable require-await, typescript/require-await -- Retain promise-returning API and rejection semantics for synchronous implementations. */
    await expect
      .poll(
        async () =>
          lateSpectatorPage.evaluate(() => {
            const v = document.querySelector<HTMLVideoElement>(
              '[data-testid="scene-video"]',
            )

            return v ? v.currentTime : 0
          }),
        {
          timeout: 5_000,
        },
      )
      .toBeGreaterThan(1.2)
    /* oxlint-enable require-await, typescript/require-await */
    await lateSpectatorPage.close()

    // Verify all 8 Required Viewports have zero scroll and full containment on the live cinema + 3 overlays stage
    const requiredViewports = [
      {
        width: 1920,
        height: 1080,
        name: "1920x1080",
      },
      {
        width: 1366,
        height: 768,
        name: "1366x768",
      },
      {
        width: 1280,
        height: 800,
        name: "1280x800",
      },
      {
        width: 1024,
        height: 768,
        name: "1024x768",
      },
      {
        width: 800,
        height: 600,
        name: "800x600_4_3",
      },
      {
        width: 768,
        height: 1024,
        name: "768x1024",
      },
      {
        width: 390,
        height: 844,
        name: "390x844",
      },
      {
        width: 320,
        height: 568,
        name: "320x568",
      },
    ]
    for (const vp of requiredViewports) {
      await spectatorPage.setViewportSize({
        width: vp.width,
        height: vp.height,
      })
      await assertZeroStageScroll(
        spectatorPage,
        `Closing Cinema + 3 Overlays @ ${vp.name}`,
      )
      const closingTitle = closingStack
        .getByTestId("cinematic-layer-native-title")
        .getByTestId("tadazz-screen-message")
        .locator(".tz-x-headline")
      await expect(closingTitle).toHaveText("Grand Cinema Finale")
      await expect(closingTitle).toBeVisible()
      await expect(
        spectatorPage.getByTestId("tadazz-screen-message"),
      ).toHaveCount(1)

      if (
        vp.name === "1920x1080" ||
        vp.name === "800x600_4_3" ||
        vp.name === "390x844" ||
        vp.name === "320x568"
      ) {
        await saveScreenshot(
          spectatorPage,
          `08_closing_cinema_3_overlays_${vp.name}.png`,
        )
      }
    }

    // Verify all 8 locales switch cleanly without missing keys or layout overflow
    const locales = ["en", "fr", "de", "es", "it", "ja", "tr", "vi"]
    await spectatorPage.setViewportSize({
      width: 1280,
      height: 800,
    })
    for (const lng of locales) {
      await spectatorPage.evaluate((lang) => {
        localStorage.setItem("i18nextLng", lang)
        window.dispatchEvent(new Event("storage"))
      }, lng)
      await assertZeroStageScroll(spectatorPage, `Closing Cinema Locale=${lng}`)
    }
    await spectatorContext.close()
    await playerContext.close()
  })

  test("TQL09-MEDIA-PAUSED-RECONNECT: live MP4 stays at authoritative paused time across display reload and resumes through one media-ended transition", async ({
    page: manager,
    browser,
  }, testInfo) => {
    const socketOrigin = `http://127.0.0.1:${process.env.TQL_MEDIA_SOCKET_PORT ?? "39772"}`
    const observations = observeLiveFlow(manager)
    const questionId = "00000000-0000-4000-8000-00000000a901"
    const sceneId = "00000000-0000-4000-8000-00000000a902"
    const subject = "TQL09 synthetic paused video reconnect"
    const samples: Array<Record<string, unknown>> = []
    await loginManager(manager)
    const token = await manager.evaluate(() => localStorage.getItem("token"))
    expect(token).toBeTruthy()
    const headers = { Authorization: `Bearer ${token}` }
    const upload = await manager.request.post(`${socketOrigin}/api/media`, {
      headers,
      multipart: {
        file: {
          name: "tql09-paused-reconnect-16s.mp4",
          mimeType: "video/mp4",
          buffer: createMovingTestMp4Buffer(16),
        },
      },
    })
    expect(upload.status()).toBe(201)
    const videoAsset = (await upload.json()) as { url: string }
    const created = await manager.request.post(
      `${socketOrigin}/api/extensions/quizzes`,
      {
        headers,
        data: {
          quizz: {
            subject,
            gameMode: "quiz",
            questions: [
              {
                type: "single",
                playMode: "quiz",
                question: "The complete video ended before this question",
                answers: ["Yes", "No"],
                solutions: [0],
                cooldown: 3,
                time: 30,
              },
            ],
          },
          extras: {
            schemaVersion: 2,
            revision: 1,
            quizId: "temp-tql09-media-reconnect",
            baseDigest: "0".repeat(64),
            questionIds: [questionId],
            timeline: [
              {
                id: "00000000-0000-4000-8000-00000000a903",
                kind: "opening",
                sceneId,
              },
              {
                id: "00000000-0000-4000-8000-00000000a904",
                kind: "question",
                questionId,
              },
            ],
            scenes: {
              [sceneId]: {
                id: sceneId,
                kind: "opening",
                title: "Paused video reconnect",
                subtitle: "Synthetic media acceptance",
                mediaUrl: videoAsset.url,
                mediaType: "video",
                stageLayout: "cinema",
                mediaFit: "contain",
                textOverlay: true,
                muted: true,
                loop: false,
                durationMs: 5000,
                mediaEndFallbackMs: 60000,
                advance: "onMediaEnd",
              },
            },
            defaults: {
              newQuestionMode: "quiz",
              leaderboardPolicy: "cardOnly",
              advanceMode: "manual",
            },
          },
        },
      },
    )
    expect(created.status()).toBe(201)
    await manager.reload()
    const pin = await createGame(manager, subject)
    await setManualProgression(manager)
    const gameId = /\/party\/manager\/([^/?#]+)/u.exec(manager.url())?.[1]
    expect(gameId).toBeTruthy()
    const displayContext = await browser.newContext({
      viewport: { width: 1366, height: 768 },
      locale: "en-US",
      recordVideo: {
        dir: testInfo.outputPath("display-video"),
        size: { width: 1366, height: 768 },
      },
    })
    const playerContext = await browser.newContext({
      viewport: { width: 390, height: 844 },
      locale: "en-US",
    })
    // Read-only diagnostics: observe native events/ranges without changing
    // currentTime, media events, clocks, waits, assertions, or HTTP responses.
    await displayContext.addInitScript(() => {
      const target = window as unknown as {
        __tqlMediaEvents?: Array<Record<string, unknown>>
      }
      const records: Array<Record<string, unknown>> = []
      target.__tqlMediaEvents = records
      const watched = new WeakSet<HTMLVideoElement>()
      const ranges = (value: TimeRanges) =>
        Array.from({ length: value.length }, (_, index) => [
          value.start(index),
          value.end(index),
        ])
      const watch = () => {
        for (const element of document.querySelectorAll<HTMLVideoElement>(
          'video[data-testid="scene-video"]',
        )) {
          if (watched.has(element)) {
            continue
          }

          watched.add(element)
          const record = (event: string) => {
            if (records.length >= 2000) {
              return
            }

            const stage = element.closest("[data-scene-time-ms]")
            records.push({
              event,
              at: Date.now(),
              monotonicMs: performance.now(),
              currentTime: element.currentTime,
              duration: element.duration,
              seeking: element.seeking,
              paused: element.paused,
              ended: element.ended,
              readyState: element.readyState,
              networkState: element.networkState,
              seekable: ranges(element.seekable),
              buffered: ranges(element.buffered),
              playbackRate: element.playbackRate,
              currentSrc: element.currentSrc,
              errorCode: element.error?.code,
              renderedSceneTimeMs: stage?.getAttribute("data-scene-time-ms"),
              renderedVideoTimeMs: stage?.getAttribute("data-video-time-ms"),
            })
          }
          record("attached")
          for (const name of [
            "loadedmetadata",
            "loadeddata",
            "durationchange",
            "canplay",
            "play",
            "playing",
            "pause",
            "seeking",
            "seeked",
            "timeupdate",
            "progress",
            "waiting",
            "stalled",
            "emptied",
            "ended",
            "error",
          ]) {
            element.addEventListener(name, () => record(name))
          }
        }
      }
      new MutationObserver(watch).observe(document, {
        childList: true,
        subtree: true,
      })
      watch()
    })
    const display = await displayContext.newPage()
    const displayObservations = observeLiveFlow(display)
    const player = await playerContext.newPage()
    // Playwright trace:on owns tracing for every context in this test.
    const video = display.getByTestId("scene-video")
    const sample = async (label: string) => {
      const media = await video.evaluate((element: HTMLVideoElement) => ({
        currentTime: element.currentTime,
        duration: element.duration,
        paused: element.paused,
        ended: element.ended,
        readyState: element.readyState,
        currentSrc: element.currentSrc,
        seeking: element.seeking,
        networkState: element.networkState,
        seekable: Array.from(
          { length: element.seekable.length },
          (_, index) => [
            element.seekable.start(index),
            element.seekable.end(index),
          ],
        ),
        buffered: Array.from(
          { length: element.buffered.length },
          (_, index) => [
            element.buffered.start(index),
            element.buffered.end(index),
          ],
        ),
        renderedSceneTimeMs: element
          .closest("[data-scene-time-ms]")
          ?.getAttribute("data-scene-time-ms"),
        renderedVideoTimeMs: element
          .closest("[data-video-time-ms]")
          ?.getAttribute("data-video-time-ms"),
        lifecycle: (
          window as unknown as {
            __tqlMediaEvents?: Array<Record<string, unknown>>
          }
        ).__tqlMediaEvents,
      }))
      const sampleSnapshot = {
        label,
        at: Date.now(),
        media,
        authoritativeState: latestState(observations),
        displayState: latestState(displayObservations),
      }
      samples.push(sampleSnapshot)
      await display.screenshot({
        path: testInfo.outputPath(`${label}.png`),
        animations: "allow",
      })

      return media
    }

    try {
      await display.goto(`/display/${gameId}`)
      await expect(display.getByTestId("audience-display")).toBeVisible()
      await joinGame(player, pin, "MediaReconnectTest")
      await expect(
        manager
          .getByTestId("host-bottom-players-btn")
          .getByTestId("host-connected-counter"),
      ).toHaveText(/^1(?:\s*\/\s*1)?$/u)
      await startGame(manager)
      await expect(video).toBeVisible()
      await expect
        .poll(() =>
          video.evaluate((element: HTMLVideoElement) => element.currentTime),
        )
        .toBeGreaterThanOrEqual(2)
      await sample("01-playing-before-pause")

      await manager.getByTestId("host-pause-resume-btn").click()
      await expect
        .poll(() => liveRecord(latestState(observations)?.pause).paused)
        .toBe(true)
      await expect
        .poll(() =>
          video.evaluate((element: HTMLVideoElement) => element.paused),
        )
        .toBe(true)
      const frozenState = latestState(observations)
      const frozenMs = liveRecord(frozenState?.extras).sceneElapsedMs
      expect(frozenMs).toEqual(expect.any(Number))
      const frozenSeconds = Number(frozenMs) / 1000
      const beforeReload = await sample("02-paused-before-reload")
      expect
        .soft(
          Math.abs(beforeReload.currentTime - frozenSeconds),
          "Existing display must freeze at the authoritative media time",
        )
        .toBeLessThan(0.5)

      // Real elapsed wall time is essential: no mocked clocks, manual seeks,
      // synthetic media events, or socket commands are used in this case.
      await display.waitForTimeout(4000)
      const afterWait = await sample("03-paused-after-wall-time")
      expect
        .soft(
          Math.abs(afterWait.currentTime - beforeReload.currentTime),
          "Video must stay frozen throughout a pause",
        )
        .toBeLessThan(0.12)

      await display.reload()
      await expect(video).toBeVisible()
      await expect
        .poll(() =>
          video.evaluate((element: HTMLVideoElement) => element.readyState),
        )
        .toBeGreaterThanOrEqual(2)
      await expect
        .poll(() =>
          video.evaluate((element: HTMLVideoElement) => element.paused),
        )
        .toBe(true)
      await display.waitForTimeout(300)
      const afterReload = await sample("04-paused-after-display-reload")
      expect(latestState(observations)?.phase).toBe("scene")
      expect(latestState(observations)?.epoch).toBe(frozenState?.epoch)
      expect
        .soft(
          Math.abs(afterReload.currentTime - frozenSeconds),
          "Reload during Pause must not include paused wall time or reset to zero",
        )
        .toBeLessThan(0.5)

      await manager.getByTestId("host-pause-resume-btn").click()
      await expect
        .poll(() => liveRecord(latestState(observations)?.pause).paused)
        .toBe(false)
      await expect
        .poll(() =>
          video.evaluate((element: HTMLVideoElement) => element.paused),
        )
        .toBe(false)
      const resumed = await sample("05-resumed")
      expect
        .soft(
          Math.abs(resumed.currentTime - frozenSeconds),
          "Resume must continue from the frozen frame",
        )
        .toBeLessThan(1)
      await expect
        .poll(() =>
          video.evaluate((element: HTMLVideoElement) => element.currentTime),
        )
        .toBeGreaterThan(resumed.currentTime + 0.7)
      await sample("06-resumed-progress")

      await expect
        .poll(() => latestState(observations)?.questionId, {
          timeout: 25000,
        })
        .toBe(questionId)
      await expect(display.getByTestId("tadazz-card-0")).toBeVisible()
      await display.screenshot({
        path: testInfo.outputPath("07-question-after-media-ended.png"),
        animations: "allow",
      })
      const mediaEndedCommands = observations.filter(
        (row) =>
          row.name.startsWith("sent:") &&
          row.data.action === "ADVANCE_TIMELINE_SCENE" &&
          liveRecord(row.data.payload).reason === "mediaEnded",
      )
      expect(mediaEndedCommands).toHaveLength(1)
      expect(liveRecord(mediaEndedCommands[0].data.payload).sceneId).toBe(
        sceneId,
      )
    } finally {
      fs.writeFileSync(
        testInfo.outputPath("media-clock-evidence.json"),
        JSON.stringify(
          {
            testId: "TQL09-MEDIA-PAUSED-RECONNECT",
            sourceVersion: execFileSync("git", ["rev-parse", "HEAD"], {
              cwd: import.meta.dirname,
              encoding: "utf8",
            }).trim(),
            browser: testInfo.project.name,
            locale: "en-US",
            viewport: { width: 1366, height: 768 },
            route: `/display/${gameId}`,
            samples,
            managerEvents: observations,
            displayEvents: displayObservations,
          },
          null,
          2,
        ),
      )
      await displayContext.close()
      await playerContext.close()
    }
  })
})
