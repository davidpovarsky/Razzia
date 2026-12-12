import {
  expect,
  type Locator,
  type Page,
  type TestInfo,
} from "@playwright/test"
import { createHash } from "node:crypto"
import { lstatSync, readFileSync, realpathSync, writeFileSync } from "node:fs"
import { isAbsolute, relative, resolve, sep } from "node:path"
import { z } from "zod"
import { quizzValidator } from "@razzia/common/validators/quizz"
import {
  tadaShowV1Schema,
  type TadaShowV1Output,
} from "../../../extensions/src/core/show-authoring-schema"
import { nativeBundleToAuthoredShow } from "../../../extensions/src/core/show-authoring-convert"
import { quizExtrasV2Schema } from "../../../extensions/src/core/studio-timeline-schema"
import { applicationPackagePreviewSchema } from "../../../extensions/src/core/show-library/application-package-preview"

const digest = z.string().regex(/^[a-f0-9]{64}$/u)
const commit = z.string().regex(/^[a-f0-9]{40}$/u)
const filePin = z.strictObject({
  path: z.string().min(1),
  bytes: z.number().int().positive(),
  sha256: digest,
})

/** NEW Staff-only admission. A held proposal is deliberately not executable. */
export const staffAdmissionSchema = z.strictObject({
  format: z.literal("tadazz-staff-real-acceptance-v1"),
  ready: z.boolean(),
  productCommit: commit,
  archive: filePin.extend({ url: z.string().startsWith("/tadazz-show/") }),
  authoredShow: filePin,
  cover: filePin.extend({ url: z.string().startsWith("/tadazz-show/") }),
  originalConfig: filePin,
  compilerWorker: filePin,
  runtime: z
    .strictObject({
      runId: z.string().regex(/^[a-z0-9-]+$/u),
      executionCommit: commit,
      image: z.string().regex(/^sha256:[a-f0-9]{64}$/u),
      configPath: z
        .string()
        .regex(/^\/evidence\/package-staging-staff-[a-z0-9-]+$/u),
      outputRoot: z.string().regex(/^\/evidence\/staff-template-[a-z0-9-]+$/u),
      ports: z.tuple([
        z.literal(3190),
        z.literal(3191),
        z.literal(3192),
        z.literal(3194),
      ]),
      ownerReceipt: filePin,
      runtimeGrant: filePin,
      applicationBuildReceipt: filePin,
      compilerImageReceipt: filePin,
    })
    .nullable(),
})

export type StaffAdmission = z.infer<typeof staffAdmissionSchema>

export function sha256(bytes: Uint8Array) {
  return createHash("sha256").update(bytes).digest("hex")
}

function readPinned(root: string, pin: z.infer<typeof filePin>) {
  const path = resolve(root, pin.path)
  const rel = relative(root, path)

  if (isAbsolute(pin.path) || rel.startsWith("..") || isAbsolute(rel)) {
    throw new Error("Staff source pin must be repository-relative")
  }

  const stat = lstatSync(path)

  if (!stat.isFile() || stat.isSymbolicLink()) {
    throw new Error(`Staff pin is not an ordinary file: ${pin.path}`)
  }

  const bytes = readFileSync(path)

  if (bytes.length !== pin.bytes || sha256(bytes) !== pin.sha256) {
    throw new Error(`Staff source pin mismatch: ${pin.path}`)
  }

  return bytes
}

function verifyReceipt(pin: z.infer<typeof filePin>) {
  const evidenceRoot = realpathSync("/evidence")
  const contained = (path: string) => {
    const rel = relative(evidenceRoot, path)

    return (
      rel !== "" &&
      rel !== ".." &&
      !rel.startsWith(`..${sep}`) &&
      !isAbsolute(rel)
    )
  }
  const path = resolve(pin.path)

  if (!isAbsolute(pin.path) || !contained(path)) {
    throw new Error("Staff runtime receipts must stay in owned /evidence")
  }

  const stat = lstatSync(path)

  if (!stat.isFile() || stat.isSymbolicLink()) {
    throw new Error(
      `Staff runtime receipt is not an ordinary file: ${pin.path}`,
    )
  }

  const canonicalPath = realpathSync(path)

  if (!contained(canonicalPath)) {
    throw new Error("Staff runtime receipt resolves outside owned /evidence")
  }

  const bytes = readFileSync(canonicalPath)

  if (bytes.length !== pin.bytes || sha256(bytes) !== pin.sha256) {
    throw new Error(`Staff runtime receipt mismatch: ${pin.path}`)
  }

  return bytes
}

export function readStaffAdmission(root: string) {
  const path = process.env.TADAZZ_STAFF_QA_ADMISSION

  if (!path) {
    throw new Error("Staff QA requires a separately reviewed runtime admission")
  }

  const binding = staffAdmissionSchema.parse(
    JSON.parse(readFileSync(path, "utf8")),
  )

  if (!binding.ready || !binding.runtime) {
    throw new Error("Staff acceptance is held; no runtime grant is bound")
  }

  const { runtime } = binding

  if (
    process.platform !== "linux" ||
    process.env.TADAZZ_REMOTE_QA !== "1" ||
    process.env.TADAZZ_PACKAGE_SOURCE_SHA !== runtime.executionCommit ||
    process.env.TADAZZ_STAFF_QA_RUN_ID !== runtime.runId
  ) {
    throw new Error("Staff QA requires the exact admitted isolated execution")
  }

  for (const pin of [
    binding.archive,
    binding.authoredShow,
    binding.cover,
    binding.originalConfig,
    binding.compilerWorker,
  ]) {
    readPinned(root, pin)
  }

  const owner = z
    .object({
      runId: z.string(),
      configPath: z.string(),
      outputRoot: z.string(),
      freshNamespace: z.literal(true),
      syntheticAccountsOnly: z.literal(true),
      network: z.literal("none"),
      ports: z.array(z.number()),
    })
    .parse(JSON.parse(verifyReceipt(runtime.ownerReceipt).toString("utf8")))

  if (
    owner.runId !== runtime.runId ||
    owner.configPath !== runtime.configPath ||
    owner.outputRoot !== runtime.outputRoot ||
    JSON.stringify(owner.ports) !== JSON.stringify(runtime.ports)
  ) {
    throw new Error("Staff account/output ownership does not match admission")
  }

  for (const pin of [
    runtime.runtimeGrant,
    runtime.applicationBuildReceipt,
    runtime.compilerImageReceipt,
  ]) {
    verifyReceipt(pin)
  }

  // These receipts need a genuine future owner/host review. Reading them is not
  // a substitute for its image, resource, network, worker or closure checks.
  return { ...binding, runtime }
}

export function originalStaffShow(root: string, binding: StaffAdmission) {
  return tadaShowV1Schema.parse(
    JSON.parse(readPinned(root, binding.authoredShow).toString("utf8")),
  )
}

export const receiptSchema = z.object({
  uploadId: z.string().regex(/^[a-zA-Z0-9_-]+$/u),
  sourceDigest: digest,
  buildDigest: digest.nullable(),
  revision: z.number().int().positive(),
  phase: z.string(),
  reviewed: z.boolean(),
  installedGames: z.array(z.string()),
  manifest: z.object({
    id: z.literal("staff-party-template"),
    version: z.literal("1.0.0"),
    contents: z.array(
      z.object({
        id: z.string(),
        kind: z.string(),
        demo: z.boolean(),
        themeRef: z.string().optional(),
      }),
    ),
  }),
})

export function parsePreview(value: unknown) {
  const { show, ...context } = z
    .object({
      show: tadaShowV1Schema,
    })
    .loose()
    .parse(value)

  return { show, context: applicationPackagePreviewSchema.parse(context) }
}

function displayOrText<T>(
  display: T | null | undefined,
): NonNullable<T> | "text" {
  return display ?? "text"
}

export function questionSemantics(
  show: TadaShowV1Output,
  includeNotes: boolean,
) {
  return show.cards.flatMap((card) => {
    if (card.kind !== "quiz" && card.kind !== "survey") {
      return []
    }

    return [
      {
        kind: card.kind,
        questionType: card.questionType,
        question: card.question,
        category: card.category ?? "",
        note: includeNotes ? (card.note ?? "") : "",
        timeSeconds: card.timeSeconds,
        answers: card.answers.map((answer) => ({
          text: answer.text,
          display: displayOrText(answer.display),
          imageUrl: answer.imageUrl ?? null,
        })),
        correctAnswers: card.kind === "quiz" ? card.correctAnswers : [],
      },
    ]
  })
}

export function expectOriginalQuestions(
  actual: TadaShowV1Output,
  original: TadaShowV1Output,
  includeNotes: boolean,
) {
  expect(actual.cards).toHaveLength(43)
  expect(actual.cards.map((card) => card.kind)).toEqual(
    original.cards.map((card) => card.kind),
  )
  const questions = questionSemantics(actual, includeNotes)
  expect(questions).toHaveLength(34)
  expect(questions).toEqual(questionSemantics(original, includeNotes))

  if (includeNotes) {
    expect(
      questions.filter((question) => question.note.length > 0),
    ).toHaveLength(18)
  }
}

// The nine current Staff scenes have no scene media to rewrite.
// Compare every original parsed field; only the importer-generated key differs.
// Additional parser defaults on the native export do not erase authored fields.
export function expectOriginalScenes(
  actual: TadaShowV1Output,
  original: TadaShowV1Output,
) {
  const scenes = (show: TadaShowV1Output) =>
    show.cards
      .filter((card) => card.kind !== "quiz" && card.kind !== "survey")
      .map(({ key: _key, ...card }) => card)
  const expected = scenes(original)
  const received = scenes(actual)
  expect(expected).toHaveLength(9)
  expect(received).toHaveLength(9)
  expected.forEach((scene, index) => {
    expect(received.at(index)).toMatchObject(scene)
  })
  expect(actual.title).toBe(original.title)
  expect(actual.note).toBe(original.note)
}

export async function readInstalledState(
  page: Page,
  id: string,
  token: string,
) {
  const headers = { Authorization: `Bearer ${token}` }
  const [base, composite] = await Promise.all([
    page.request.get(`/api/quizz/${encodeURIComponent(id)}`, { headers }),
    page.request.get(`/api/extensions/quizzes/${encodeURIComponent(id)}`, {
      headers,
    }),
  ])
  expect(base.ok(), await base.text()).toBe(true)
  expect(composite.ok(), await composite.text()).toBe(true)
  const rawQuizz: unknown = await base.json()
  const quizz = quizzValidator.parse(rawQuizz)
  const state = z
    .object({
      quizId: z.string(),
      exists: z.literal(true),
      baseDigest: digest,
      extras: quizExtrasV2Schema,
    })
    .parse(await composite.json())
  expect(state.quizId).toBe(id)
  expect(state.extras.quizId).toBe(id)
  expect(state.extras.questionIds).toHaveLength(34)
  expect(state.extras.timeline).toHaveLength(43)
  const show = tadaShowV1Schema.parse(
    nativeBundleToAuthoredShow({
      quizz,
      extras: state.extras,
    }),
  )

  return { rawQuizz, quizz, ...state, show }
}

export async function seekChapter(slider: Locator, target: number) {
  expect(Number.isSafeInteger(target) && target >= 0 && target < 200).toBe(true)
  await slider.press("Home")
  await expect(slider).toHaveValue("0")
  await expect(slider).toHaveAttribute("aria-busy", "false")
  const advance = async (current: number): Promise<void> => {
    if (current >= target) {
      return
    }

    await slider.press("ArrowRight")
    await expect(slider).toHaveValue(String(current + 1))
    await expect(slider).toHaveAttribute("aria-busy", "false")
    await advance(current + 1)
  }

  await advance(0)
}

export async function expectImagesDecoded(images: Locator) {
  await expect
    .poll(() =>
      images.evaluateAll((nodes) =>
        nodes.every(
          (node) =>
            node instanceof HTMLImageElement &&
            node.complete &&
            node.naturalWidth > 0,
        ),
      ),
    )
    .toBe(true)
}

function safeUrl(value: string) {
  try {
    const url = new URL(value)

    for (const key of ["ticket", "token", "code"]) {
      if (url.searchParams.has(key)) {
        url.searchParams.set(key, "[redacted]")
      }
    }

    return url.toString()
  } catch {
    return value
  }
}

export async function observeStaffJourney(page: Page, info: TestInfo) {
  let step = "setup"
  let pngBytes = 0
  let terminalImageFailure = false
  const events: Array<Record<string, unknown>> = []
  const images: Array<Record<string, unknown>> = []
  const observations: Array<Record<string, unknown>> = []
  const failures: Array<Record<string, unknown>> = []
  const secrets = new Set<string>()
  const redact = (value: string) => {
    let text = value

    for (const secret of secrets) {
      text = text.split(secret).join("[redacted]")
    }

    return text.replace(
      /([?&](?:ticket|token|code)=)[^\s&"'<>]+/gu,
      "$1[redacted]",
    )
  }
  const record = (
    kind: string,
    details: Record<string, unknown>,
    fatal: boolean,
  ) => {
    const event = {
      kind,
      step,
      at: new Date().toISOString(),
      page: safeUrl(page.url()),
      ...details,
    }
    events.push(event)

    if (fatal) {
      failures.push(event)
    }
  }

  page.on("console", (message) => {
    const location = message.location()
    record(
      "console",
      {
        type: message.type(),
        text: redact(message.text()),
        location: { ...location, url: safeUrl(location.url) },
        frameCandidates: page
          .frames()
          .filter((frame) => frame.url() === location.url)
          .map((frame) => safeUrl(frame.url())),
      },
      message.type() === "error",
    )
  })
  page.on("pageerror", (error) =>
    record(
      "pageerror",
      {
        message: redact(error.message),
        stack: redact(error.stack ?? ""),
      },
      true,
    ),
  )
  page.on("requestfailed", (request) =>
    record(
      "requestfailed",
      {
        method: request.method(),
        url: safeUrl(request.url()),
        error: request.failure()?.errorText,
      },
      true,
    ),
  )
  page.on("response", (response) => {
    if (response.status() >= 400) {
      record(
        "http-error",
        {
          method: response.request().method(),
          url: safeUrl(response.url()),
          status: response.status(),
        },
        true,
      )
    }
  })
  page.on("request", (request) => {
    const url = new URL(request.url())

    if (
      ["http:", "https:"].includes(url.protocol) &&
      !["http://127.0.0.1:3190", "https://localhost:3192"].includes(url.origin)
    ) {
      record("unexpected-network", { url: safeUrl(request.url()) }, true)
    }
  })
  await page.exposeBinding(
    "__staffQaSecurityViolation",
    (source, value: unknown) => {
      const violation = z
        .object({
          effectiveDirective: z.string(),
          blockedURI: z.string(),
          sourceFile: z.string(),
          lineNumber: z.number(),
          columnNumber: z.number(),
          disposition: z.string(),
        })
        .parse(value)
      record(
        "securitypolicyviolation",
        {
          ...violation,
          blockedURI: safeUrl(violation.blockedURI),
          sourceFile: safeUrl(violation.sourceFile),
          frame: safeUrl(source.frame.url()),
        },
        true,
      )
    },
  )
  await page.addInitScript(() => {
    function isReporter(
      value: unknown,
    ): value is (payload: unknown) => unknown {
      return typeof value === "function"
    }

    document.addEventListener("securitypolicyviolation", (event) => {
      const report: unknown = Reflect.get(window, "__staffQaSecurityViolation")

      if (isReporter(report)) {
        void report({
          effectiveDirective: event.effectiveDirective,
          blockedURI: event.blockedURI,
          sourceFile: event.sourceFile,
          lineNumber: event.lineNumber,
          columnNumber: event.columnNumber,
          disposition: event.disposition,
        })
      }
    })
  })

  return {
    step(value: string) {
      step = value
    },
    secret(value: string) {
      secrets.add(value)
    },
    note(value: Record<string, unknown>) {
      observations.push({ step, ...value })
    },
    failure(error: unknown) {
      record(
        "test-failure",
        {
          message: redact(
            error instanceof Error ? error.message : String(error),
          ),
          stack: redact(error instanceof Error ? (error.stack ?? "") : ""),
        },
        true,
      )
    },
    async screenshot(name: string) {
      if (terminalImageFailure) {
        throw new Error("Staff image budget already failed")
      }

      await page.evaluate(async () => {
        await document.fonts.ready
      })
      const buffer = await page.screenshot({ fullPage: false, type: "png" })
      const validPng =
        buffer.length >= 24 &&
        buffer
          .subarray(0, 8)
          .equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
      const width = validPng ? buffer.readUInt32BE(16) : 0
      const height = validPng ? buffer.readUInt32BE(20) : 0
      const viewport = page.viewportSize()
      const metadata = {
        name,
        step,
        width,
        height,
        bytes: buffer.length,
        sha256: sha256(buffer),
        viewport,
        status: "NOT_WRITTEN",
      }
      images.push(metadata)

      if (
        !validPng ||
        !viewport ||
        width !== viewport.width ||
        height !== viewport.height ||
        images.length > 6 ||
        buffer.length > 5 * 1024 * 1024 ||
        pngBytes + buffer.length > 24 * 1024 * 1024
      ) {
        terminalImageFailure = true
        record("image-budget", metadata, true)
        throw new Error("Staff original PNG exceeds the pre-write image budget")
      }

      writeFileSync(info.outputPath(name), buffer, { flag: "wx" })
      pngBytes += buffer.length
      metadata.status = "ORIGINAL_WRITTEN"
      const geometry = await page.evaluate(() => ({
        viewport: { width: innerWidth, height: innerHeight },
        document: {
          width: document.documentElement.scrollWidth,
          height: document.documentElement.scrollHeight,
        },
        direction: getComputedStyle(document.documentElement).direction,
      }))
      observations.push({ step, image: name, geometry })
    },
    assertClean() {
      expect(
        failures,
        "All console/page/CSP/network failures remain reported",
      ).toEqual([])
      expect(images).toHaveLength(6)
    },
    async finish(completed: boolean) {
      const report = JSON.stringify(
        {
          format: "tadazz-staff-real-journey-v1",
          project: info.project.name,
          status: completed
            ? "ASSERTIONS_COMPLETED_VISUAL_REVIEW_PENDING"
            : "FAIL_OR_INTERRUPTED",
          playwrightStatusAtFinally: info.status,
          expectedStatus: info.expectedStatus,
          failures,
          events,
          observations,
          images,
          imageBytes: pngBytes,
          limits: {
            originalPngCount: 6,
            perPngBytes: 5 * 1024 * 1024,
            totalPngBytes: 24 * 1024 * 1024,
          },
          visualAcceptance: "REQUIRES_PERSONAL_ORIGINAL_IMAGE_REVIEW",
          scope: "One real private fixture account; no live customer data",
        },
        null,
        2,
      )
      writeFileSync(info.outputPath("STAFF_JOURNEY.json"), `${report}\n`, {
        flag: "wx",
      })
      await info.attach("Staff actual journey", {
        body: Buffer.from(report),
        contentType: "application/json",
      })
    },
  }
}
