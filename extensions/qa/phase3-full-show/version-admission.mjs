import assert from "node:assert/strict"
import fs from "node:fs"
import path from "node:path"
import { FULL_SHOW_META_V3 } from "../../src/mcp-app/contracts/full-show-frame.ts"
import { hashJson } from "../../src/mcp-app/contracts/canonical.ts"
import { openWorkspacePanel } from "./workspace-controls.mjs"

/** Original native iframe, issuer and AppBridge; no replacement renderer or media. */
export async function verifyVersionAdmission({
  page,
  scenario,
  engine,
  theme,
  ref,
  evidence,
  loadNativeChapter,
  readFrame,
  readRecord,
}) {
  const before = await readRecord()
  const expectedRef = { id: ref.id, version: ref.version }
  const actualRef = JSON.parse(before.authoredShowJson).defaults.showTheme
  assert.equal(actualRef.id, ref.id)
  assert.equal(actualRef.version, ref.version)
  const chapters = scenario.chapters.filter(
    (chapter) => chapter.questionOrdinal === 3,
  )
  assert.equal(chapters.length, 5)
  assert.equal(new Set(chapters.map((chapter) => chapter.kind)).size, 5)
  const voting = chapters.find((chapter) => chapter.kind === "voting")
  assert(voting)
  const witness = {
    engine,
    theme,
    check:
      "MCP exact version admission, localized five-phase rendering and actual native audio",
    ref: expectedRef,
    definitionSha256: ref.definitionSha256,
    rendererId: ref.rendererId,
    status: "running",
    claim:
      "Isolated original issuer/MCP/AppBridge/native iframe; not production or human listening",
    checks: [],
    phases: [],
    audio: [],
  }
  const file = path.join(
    evidence,
    engine + "-" + theme + "-version-admission.json",
  )
  const publish = () =>
    fs.writeFileSync(file, JSON.stringify(witness, null, 2) + "\n")
  const check = (name, value) => {
    assert(value, name)
    witness.checks.push({ name, passed: true })
    publish()
  }
  const media = (child) =>
    child.evaluate(() =>
      window.__nativeAudio.map((element, index) => ({
        index,
        src: element.currentSrc || element.src,
        attributeSrc: element.getAttribute("src"),
        time: element.currentTime,
        duration: Number.isFinite(element.duration) ? element.duration : null,
        readyState: element.readyState,
        volume: element.volume,
        muted: element.muted,
        paused: element.paused,
        ended: element.ended,
        loop: element.loop,
        error: element.error?.code ?? null,
      })),
    )
  const validateFrame = (chapter, locale) => {
    const result = readFrame()
    assert.notEqual(result.isError, true)
    const frame = result._meta[FULL_SHOW_META_V3]
    assert.equal(frame.theme.id, ref.id)
    assert.equal(frame.theme.version, ref.version)
    assert.equal(frame.theme.definitionSha256, ref.definitionSha256)
    assert.equal(frame.theme.rendererId, ref.rendererId)
    assert.equal(frame.inventory.selectedChapterId, chapter.id)
    assert.equal(frame.inventory.context.locale, locale)
    assert.equal(hashJson(frame), result.structuredContent.data.frameDigest)
    return {
      theme: frame.theme,
      selectedChapterId: frame.inventory.selectedChapterId,
      frameDigest: result.structuredContent.data.frameDigest,
    }
  }
  publish()
  try {
    for (const locale of ["he", "en"]) {
      scenario.selection.context.locale = locale
      for (const chapter of chapters) {
        await loadNativeChapter(chapter)
        const iframe = page.frameLocator("iframe")
        const widget = iframe.getByTestId("full-show-widget")
        const stage = iframe.locator(
          '[data-full-show-chapter="' + chapter.id + '"]',
        )
        const frame = validateFrame(chapter, locale)
        const lang = await widget.getAttribute("lang")
        const dir = await widget.getAttribute("dir")
        assert.equal(lang, locale)
        assert.equal(dir, locale === "he" ? "rtl" : "ltr")
        const themeId = await stage.getAttribute("data-full-show-theme")
        assert.equal(
          themeId,
          ref.id,
          "The original stage must keep the admitted theme",
        )
        const content = (
          await iframe.locator(".widget-native-stage").innerText()
        ).trim()
        assert(content.length > 0)
        assert.doesNotMatch(content, /PRIVATE_NOTE_|authoredShowJson/u)
        const bounds = await iframe
          .locator(".widget-native-stage")
          .boundingBox()
        assert(bounds && bounds.width > 100 && bounds.height > 100)
        witness.phases.push({
          locale,
          lang,
          dir,
          chapterId: chapter.id,
          kind: chapter.kind,
          themeId,
          bounds,
          ...frame,
        })
        check(
          locale +
            ": " +
            chapter.kind +
            " exact theme/version/digest and visible native stage",
          true,
        )
        if (["voting", "results"].includes(chapter.kind)) {
          await iframe.locator(".widget-native-stage").screenshot({
            path: path.join(
              evidence,
              engine + "-" + theme + "-" + locale + "-" + chapter.kind + ".png",
            ),
          })
        }
      }
      await loadNativeChapter(voting)
      const iframe = page.frameLocator("iframe")
      const child = page
        .frames()
        .find((frame) => frame.url().endsWith("/widget"))
      assert(child)
      validateFrame(voting, locale)
      const audioProjection =
        readFrame()._meta[FULL_SHOW_META_V3].presentation.audio
      const expectedMusic =
        audioProjection?.soundtrack?.url ?? audioProjection?.cue?.url
      assert(typeof expectedMusic === "string" && expectedMusic.length > 0)
      const expectedMusicUrl = new URL(expectedMusic, "https://tadazz.com").href
      const beforeGesture = await media(child)
      const preGestureCalls = await child.evaluate(() =>
        window.__nativePlayCalls.slice(),
      )
      check(
        locale + ": no native playback before explicit user gesture",
        beforeGesture.every((element) => element.paused),
      )
      await openWorkspacePanel(page, "display")
      await iframe.getByTestId("full-show-enable-audio").click()
      const stage = iframe.locator(
        '[data-full-show-chapter="' + voting.id + '"]',
      )
      if ((await stage.getAttribute("data-playback-paused")) === "true") {
        await iframe.getByTestId("full-show-pause").click()
      }
      await child.waitForFunction(
        () =>
          window.__nativeAudio.some(
            (element) =>
              !element.paused &&
              !element.ended &&
              !element.muted &&
              element.volume > 0 &&
              element.readyState >= 2 &&
              Number.isFinite(element.duration) &&
              element.duration > 0 &&
              element.currentTime > 0.08,
          ),
        undefined,
        { timeout: 15000 },
      )
      const first = await media(child)
      await child.waitForFunction(
        (previous) =>
          window.__nativeAudio.some(
            (element, index) =>
              !element.paused &&
              !element.muted &&
              element.volume > 0 &&
              element.currentTime >
                (previous.find((item) => item.index === index)?.time ??
                  Infinity) +
                  0.15,
          ),
        first,
        { timeout: 10000 },
      )
      const second = await media(child)
      const calls = await child.evaluate(() => window.__nativePlayCalls.slice())
      check(
        locale + ": native play promise resolves after the user action",
        calls
          .slice(preGestureCalls.length)
          .some((call) => typeof call.resolved === "number"),
      )
      const advanced = second.filter(
        (element) =>
          element.readyState >= 2 &&
          element.duration > 0 &&
          !element.paused &&
          !element.muted &&
          element.volume > 0 &&
          element.time >
            (first.find((item) => item.index === element.index)?.time ??
              Infinity) +
              0.1,
      )
      check(
        locale + ": decoded native media advances at nonzero volume",
        advanced.length > 0,
      )
      check(
        locale + ": at most one looped background owner",
        second.filter(
          (element) => element.loop && !element.paused && element.volume > 0,
        ).length <= 1,
      )
      check(
        locale + ": decoded soundtrack matches the admitted current-phase URL",
        advanced.some((element) => element.src === expectedMusicUrl),
      )
      const audioReceipt = {
        expectedMusicUrl,
        locale,
        beforeGesture,
        preGestureCalls,
        first,
        second,
        advanced,
        calls,
      }
      witness.audio.push(audioReceipt)
      await iframe.getByTestId("full-show-mute-audio").click()
      await child.waitForFunction(() =>
        window.__nativeAudio.every(
          (element) => element.paused || element.muted || element.volume === 0,
        ),
      )
      audioReceipt.muted = await media(child)
      check(locale + ": explicit mute silences native media", true)
      await iframe.getByTestId("full-show-enable-audio").click()
      await child.waitForFunction(() =>
        window.__nativeAudio.some(
          (element) =>
            !element.paused &&
            !element.muted &&
            element.volume > 0 &&
            element.readyState >= 2 &&
            element.currentTime > 0,
        ),
      )
      audioReceipt.unmuted = await media(child)
      check(locale + ": explicit unmute restores native playback", true)
      await page.evaluate(() => window.__host.toolChange())
      await iframe
        .locator("[data-full-show-chapter]")
        .waitFor({ state: "detached" })
      await child.waitForFunction(() =>
        window.__nativeAudio.every(
          (element) => element.paused && !element.getAttribute("src"),
        ),
      )
      audioReceipt.closed = await media(child)
      check(locale + ": changing the host tool releases native playback", true)
    }
    const after = await readRecord()
    check(
      "Draft content and revision remain unchanged",
      after.revision === before.revision &&
        after.authoredShowJson === before.authoredShowJson,
    )
    witness.status = "PASS"
    publish()
    return witness
  } catch (error) {
    witness.status = "FAIL"
    witness.error = String(error)
    witness.stack = error.stack?.slice(0, 3500)
    try {
      await page.screenshot({
        path: path.join(evidence, engine + "-" + theme + "-failure.png"),
      })
    } catch {}
    publish()
    throw error
  }
}
