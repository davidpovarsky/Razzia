import fs from "node:fs"
import { describe, expect, it } from "vitest"
import { packageManifestSchema } from "../packages/manifest"
import {
  packageSha,
  packPackage,
  unpackPackage,
} from "../../server/packages/archive"
import { inspectPackage } from "../../server/packages/preflight"
import { normalizePackageDocument } from "../../server/packages/references"
import {
  authoredShowToNativeBundleDraft,
  nativeBundleToAuthoredShow,
} from "../show-authoring-convert"
import { tadaShowV1Schema, type TadaShowV1 } from "../show-authoring-schema"
import { parseTadaShowWorkbook } from "../show-workbook"
import { getPublicDemo } from "./public-demo-catalogue"

const fixture = new URL("../../../fixtures/staff-party-draft/", import.meta.url)
const packageRoot = new URL("package/", fixture)
const readFixture = (relative: string) =>
  fs.readFileSync(new URL(relative, fixture))
const workbook = readFixture("source/Tadazz_Staff_Event_Questions.xlsx")
const manifest = packageManifestSchema.parse(
  JSON.parse(fs.readFileSync(new URL("manifest.json", packageRoot), "utf8")),
)
const files = new Map(
  manifest.files.map((file) => [
    file.path,
    fs.readFileSync(new URL(file.path, packageRoot)),
  ]),
)
const bytes = packPackage(manifest, files)
const pkg = unpackPackage(bytes)
const show = tadaShowV1Schema.parse(
  normalizePackageDocument(pkg, "games/staff-party.tada.json"),
)

function sourceQuestions(value: TadaShowV1) {
  return value.cards.flatMap((card) =>
    card.kind === "quiz" || card.kind === "survey"
      ? [
          {
            kind: card.kind,
            questionType: card.questionType,
            question: card.question,
            answers: card.answers.map((answer) => answer.text),
            correctAnswers: card.correctAnswers ?? [],
            timeSeconds: card.timeSeconds,
          },
        ]
      : [],
  )
}

describe("unpublished Staff Party source draft", () => {
  it("preserves all 34 original workbook rows through the canonical parser and native conversion", () => {
    expect(packageSha(workbook)).toBe(
      "e35451b2c2081ac8d590c2e77496f0c7eb3269aeaf36124205c3e081e8ee37f1",
    )
    const original = parseTadaShowWorkbook(
      workbook,
      "Tadazz_Staff_Event_Questions.xlsx",
    )
    const projected = sourceQuestions(show)
    expect(projected).toHaveLength(34)
    expect(projected).toEqual(sourceQuestions(original))
    expect(projected.filter((card) => card.kind === "quiz")).toHaveLength(9)
    expect(projected.filter((card) => card.kind === "survey")).toHaveLength(25)

    const converted = authoredShowToNativeBundleDraft(show)
    expect(converted.ok, JSON.stringify(converted.diagnostics)).toBe(true)

    if (!converted.bundleDraft) {
      throw new Error("Expected a native draft")
    }

    expect(
      sourceQuestions(nativeBundleToAuthoredShow(converted.bundleDraft)),
    ).toEqual(projected)
  })

  it("keeps all 18 customization notes and four missing-media requirements in native authoring data", () => {
    const questions = show.cards.filter(
      (card) => card.kind === "quiz" || card.kind === "survey",
    )
    const incomplete = questions.slice(6, 24)
    expect(incomplete).toHaveLength(18)
    for (const card of incomplete) {
      expect(card.kind).toBe("survey")
      expect(card.correctAnswers).toEqual([])
      expect(card.note).toContain("REQUIRES CREATOR CUSTOMIZATION")
      expect(card.note).toContain("confirm the real answer")
      expect(
        card.answers.every(
          (answer) => answer.text.startsWith("[") && answer.text.endsWith("]"),
        ),
      ).toBe(true)
      expect(card.media).toBeUndefined()
    }
    expect(questions.filter((card) => card.note)).toHaveLength(18)
    expect(
      questions.flatMap((card, index) =>
        card.note?.includes("No image is supplied") ? [index + 1] : [],
      ),
    ).toEqual([17, 19, 21, 24])

    const converted = authoredShowToNativeBundleDraft(show)

    if (!converted.bundleDraft) {
      throw new Error(JSON.stringify(converted.diagnostics))
    }

    const reopened = nativeBundleToAuthoredShow(converted.bundleDraft)
    expect(reopened.note).toBe(show.note)
    expect(
      reopened.cards.flatMap((card) =>
        card.kind === "quiz" || card.kind === "survey" ? [card.note] : [],
      ),
    ).toEqual(questions.map((card) => card.note))
  })

  it("validates the real portable inventory and resolves the exact original cover without a public URL", () => {
    const cover = files.get("shared/staff-party-cover.png")
    expect(cover).toBeDefined()

    if (!cover) {
      throw new Error("Missing source cover")
    }

    expect(packageSha(cover)).toBe(
      "eafeed9ed64ca13686759de22bcfe62ba627bc6089618fa1768dfcfc72927c19",
    )
    expect(manifest.contents).toEqual([
      {
        kind: "game",
        id: "staff-party-draft",
        path: "games/staff-party.tada.json",
        posterPath: "shared/staff-party-cover.png",
        demo: false,
      },
    ])
    expect(manifest.files).toHaveLength(2)
    for (const file of manifest.files) {
      const source = files.get(file.path)
      expect(source?.length).toBe(file.bytes)
      expect(source && packageSha(source)).toBe(file.sha256)
    }
    expect(() => inspectPackage(bytes)).not.toThrow()
    expect(show.posterUrl).toBe(
      `/media/pkg_${pkg.sourceDigest.slice(0, 24)}_${packageSha(cover)}.png`,
    )
    const converted = authoredShowToNativeBundleDraft(show)
    expect(converted.bundleDraft?.extras.authoring?.posterUrl).toBe(
      show.posterUrl,
    )
  })

  it("keeps the incomplete draft outside public ready-made games", () => {
    expect(show.note).toContain("UNPUBLISHED TEMPLATE DRAFT")
    expect(getPublicDemo("staff-party-draft")).toBeFalsy()
    expect(getPublicDemo("staff-party-customization-draft")).toBeFalsy()
  })
})
