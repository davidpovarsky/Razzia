// oxlint-disable typescript/no-unnecessary-condition -- Keep runtime guards for sparse legacy maps, optional browser APIs, and asynchronous snapshots; indexed types are optimistic without noUncheckedIndexedAccess.
import { computeCanonicalBaseDigest } from "./digest"
import { ownedMediaPath } from "./owned-media-reference"
import type { QuizExtrasV2 } from "./studio-timeline-schema"
import {
  collectThemeMediaUrls,
  collectThemeExtrasMedia,
  detachThemeExtrasMedia,
} from "./show-themes/media"

// V1 and V2 share these media fields; intersecting their literal schema versions
// would reduce the entire object to never.
type MediaExtras = Partial<
  Omit<QuizExtrasV2, "schemaVersion"> & {
    schemaVersion: 1 | 2
  }
>

export type MediaReferenceField =
  | "show.themeAsset"
  | "show.poster"
  | "question.media"
  | "question.answerVisual"
  | "question.background"
  | "question.audio.showQuestion"
  | "question.audio.answersMusic"
  | "question.audio.revealResults"
  | "question.audio.effect"
  | "question.interlude.media"
  | "question.interlude.song"
  | "question.interlude.background"
  | "question.decoration.lottie"
  | "scene.media"
  | "scene.lottie"
  | "scene.overlayAnimation"
  | "scene.background"
  | "scene.audio"
  | "scene.audio.effect"
  | "show.audioCue"
  | "show.soundtrack"
  | "show.soundEffect"
  | "show.soundPack"
  | "show.decoration.lottie"
  | "show.mediaCatalog"

export interface CardMediaReference {
  quizId: string
  quizTitle: string
  cardId: string
  cardKind: "question" | "scene" | "global"
  cardLabel: string
  field: MediaReferenceField
  url: string
  mediaName: string
}

/**
 * Extracts the bare filename from a `/media/<name>` URL, or returns the trimmed URL if external.
 */
export const extractMediaNameFromUrl = (url: string): string => {
  const trimmed = url.trim()

  const owned = ownedMediaPath(trimmed)

  if (owned) {
    return owned.slice("/media/".length)
  }

  return trimmed
}

/**
 * Normalizes a media identifier (`name` or `/media/name`) to both `/media/<name>` and `<name>`.
 */
export const normalizeMediaTarget = (
  urlOrName: string,
): {
  url: string
  name: string
} => {
  const trimmed = urlOrName.trim()

  if (trimmed.startsWith("/media/")) {
    return {
      url: trimmed,
      name: trimmed.slice("/media/".length),
    }
  }

  return {
    url: `/media/${trimmed}`,
    name: trimmed,
  }
}

export interface InspectableQuizShow {
  id: string
  quizz: {
    subject?: string
    questions?: Array<{
      id?: string
      question?: string
      media?: {
        type?: string
        url?: string
      } | null
    }>
  }
  extras?: MediaExtras | null
}

/**
 * Collects all active media references within a single show (base quiz + V1/V2 extras).
 * Does NOT treat `mediaCatalog` entries alone as active card references so unassigned
 * catalog items can still be deleted when no card/global cue references them.
 */
export const collectQuizMediaReferences = (
  show: InspectableQuizShow,
): CardMediaReference[] => {
  const refs: CardMediaReference[] = []
  const quizId = show.id
  const quizTitle = show.quizz.subject?.trim() || show.id
  const questions = Array.isArray(show.quizz.questions)
    ? show.quizz.questions
    : []
  const questionIds = show.extras?.questionIds ?? []
  /* oxlint-disable max-params -- Preserve the existing positional protocol/animation API; changing callers is outside this lint repair. */
  const addRef = (
    cardId: string,
    cardKind: "question" | "scene" | "global",
    cardLabel: string,
    field: MediaReferenceField,
    url?: string | null,
  ) => {
    if (!url || typeof url !== "string") {
      return
    }

    const trimmed = url.trim()

    if (!trimmed) {
      return
    }

    refs.push({
      quizId,
      quizTitle,
      cardId,
      cardKind,
      cardLabel,
      field,
      url: trimmed,
      mediaName: extractMediaNameFromUrl(trimmed),
    })
  }

  // 1. Base questions & perQuestion extras
  /* oxlint-enable max-params */
  questions.forEach((q, idx) => {
    const qId = q.id || questionIds[idx] || `q_${idx + 1}`
    const qLabel = q.question?.trim() || `Question ${idx + 1}`

    if (q.media?.url) {
      addRef(qId, "question", qLabel, "question.media", q.media.url)
    }

    const pq = show.extras?.perQuestion?.[qId]

    if (pq) {
      if (Array.isArray(pq.answerVisuals)) {
        for (const av of pq.answerVisuals) {
          addRef(qId, "question", qLabel, "question.answerVisual", av.url)
        }
      }

      if (pq.background?.url) {
        addRef(
          qId,
          "question",
          qLabel,
          "question.background",
          pq.background.url,
        )
      }

      if (pq.audioCues?.showQuestion?.mode === "custom") {
        addRef(
          qId,
          "question",
          qLabel,
          "question.audio.showQuestion",
          pq.audioCues.showQuestion.url,
        )
      }

      if (pq.audioCues?.answersMusic?.mode === "custom") {
        addRef(
          qId,
          "question",
          qLabel,
          "question.audio.answersMusic",
          pq.audioCues.answersMusic.url,
        )
      }

      if (pq.audioCues?.revealResults?.mode === "custom") {
        addRef(
          qId,
          "question",
          qLabel,
          "question.audio.revealResults",
          pq.audioCues.revealResults.url,
        )
      }

      for (const effect of Object.values(pq.audioCues?.effects ?? {})) {
        if (effect.mode === "custom") {
          addRef(qId, "question", qLabel, "question.audio.effect", effect.url)
        }
      }

      if (pq.interlude?.background?.url) {
        addRef(
          qId,
          "question",
          qLabel,
          "question.interlude.background",
          pq.interlude.background.url,
        )
      }

      const interludeUrl =
        pq.interlude?.url ??
        (
          pq.interlude as
            | {
                mediaUrl?: string
              }
            | undefined
        )?.mediaUrl

      if (pq.interlude?.song?.url) {
        addRef(
          qId,
          "question",
          qLabel,
          "question.interlude.song",
          pq.interlude.song.url,
        )
      }

      if (interludeUrl) {
        addRef(
          qId,
          "question",
          qLabel,
          "question.interlude.media",
          interludeUrl,
        )
      }

      if (pq.questionDecoration?.lottieUrl) {
        addRef(
          qId,
          "question",
          qLabel,
          "question.decoration.lottie",
          pq.questionDecoration.lottieUrl,
        )
      }
    }
  })

  // Also scan any perQuestion keys not matched above (defensive)
  const visitedQIds = new Set(
    questions.map((q, idx) => q.id || questionIds[idx] || `q_${idx + 1}`),
  )

  if (show.extras?.perQuestion) {
    for (const [qId, pq] of Object.entries(show.extras.perQuestion)) {
      if (visitedQIds.has(qId) || !pq) {
        continue
      }

      const qLabel = `Question (${qId})`

      if (Array.isArray(pq.answerVisuals)) {
        for (const av of pq.answerVisuals) {
          addRef(qId, "question", qLabel, "question.answerVisual", av.url)
        }
      }

      if (pq.background?.url) {
        addRef(
          qId,
          "question",
          qLabel,
          "question.background",
          pq.background.url,
        )
      }

      if (pq.audioCues?.showQuestion?.mode === "custom") {
        addRef(
          qId,
          "question",
          qLabel,
          "question.audio.showQuestion",
          pq.audioCues.showQuestion.url,
        )
      }

      if (pq.audioCues?.answersMusic?.mode === "custom") {
        addRef(
          qId,
          "question",
          qLabel,
          "question.audio.answersMusic",
          pq.audioCues.answersMusic.url,
        )
      }

      if (pq.audioCues?.revealResults?.mode === "custom") {
        addRef(
          qId,
          "question",
          qLabel,
          "question.audio.revealResults",
          pq.audioCues.revealResults.url,
        )
      }

      for (const effect of Object.values(pq.audioCues?.effects ?? {})) {
        if (effect.mode === "custom") {
          addRef(qId, "question", qLabel, "question.audio.effect", effect.url)
        }
      }

      if (pq.interlude?.background?.url) {
        addRef(
          qId,
          "question",
          qLabel,
          "question.interlude.background",
          pq.interlude.background.url,
        )
      }

      const interludeUrl =
        pq.interlude?.url ??
        (
          pq.interlude as
            | {
                mediaUrl?: string
              }
            | undefined
        )?.mediaUrl

      if (pq.interlude?.song?.url) {
        addRef(
          qId,
          "question",
          qLabel,
          "question.interlude.song",
          pq.interlude.song.url,
        )
      }

      if (interludeUrl) {
        addRef(
          qId,
          "question",
          qLabel,
          "question.interlude.media",
          interludeUrl,
        )
      }

      if (pq.questionDecoration?.lottieUrl) {
        addRef(
          qId,
          "question",
          qLabel,
          "question.decoration.lottie",
          pq.questionDecoration.lottieUrl,
        )
      }
    }
  }

  // 2. Scenes
  if (show.extras?.scenes) {
    for (const [sceneId, scene] of Object.entries(show.extras.scenes)) {
      if (!scene) {
        continue
      }

      const sLabel = scene.title?.trim() || `${scene.kind} (${sceneId})`

      if ("mediaUrl" in scene && typeof scene.mediaUrl === "string") {
        addRef(sceneId, "scene", sLabel, "scene.media", scene.mediaUrl)
      }

      if (
        scene.kind === "transition" &&
        scene.birthday?.kind === "tribute" &&
        scene.birthday.imageUrl
      ) {
        addRef(sceneId, "scene", sLabel, "scene.media", scene.birthday.imageUrl)
      }

      if (scene.kind === "transition" && scene.perfectPair?.kind === "tribute" && scene.perfectPair.imageUrl) {
        addRef(sceneId, "scene", sLabel, "scene.media", scene.perfectPair.imageUrl)
      }

      if (scene.kind === "transition" && scene.throughTheYearsPhoto) {
        addRef(sceneId, "scene", sLabel, "scene.media", scene.throughTheYearsPhoto)
      }

      if ("lottieUrl" in scene && typeof scene.lottieUrl === "string") {
        addRef(sceneId, "scene", sLabel, "scene.lottie", scene.lottieUrl)
      }

      if (
        "overlayAnimations" in scene &&
        Array.isArray(scene.overlayAnimations)
      ) {
        for (const overlay of scene.overlayAnimations) {
          if (overlay && typeof overlay.assetUrl === "string") {
            addRef(
              sceneId,
              "scene",
              sLabel,
              "scene.overlayAnimation",
              overlay.assetUrl,
            )
          }
        }
      }

      if (scene.background?.url) {
        addRef(
          sceneId,
          "scene",
          sLabel,
          "scene.background",
          scene.background.url,
        )
      }

      if (scene.audio?.url && scene.audio.mode !== "mute") {
        addRef(sceneId, "scene", sLabel, "scene.audio", scene.audio.url)
      }

      for (const effect of Object.values(scene.audio?.effects ?? {})) {
        if (effect.mode === "custom") {
          addRef(sceneId, "scene", sLabel, "scene.audio.effect", effect.url)
        }
      }
    }
  }

  // 2b. Global show decoration Lottie
  if (show.extras?.defaults?.questionDecoration?.lottieUrl) {
    addRef(
      "defaults_decoration",
      "global",
      "Global Question Decoration",
      "show.decoration.lottie",
      show.extras.defaults.questionDecoration.lottieUrl,
    )
  }

  // 3. Global show audio cues
  if (show.extras?.audio?.cues) {
    for (const [cueKey, cueCfg] of Object.entries(show.extras.audio.cues)) {
      const source = (
        cueCfg as
          | {
              source?: string
            }
          | undefined
      )?.source

      if ((source === "media" || source === "custom") && cueCfg?.url) {
        addRef(
          `audio_${cueKey}`,
          "global",
          `Global Cue: ${cueKey}`,
          "show.audioCue",
          cueCfg.url,
        )
      }
    }
  }

  for (const [slot, setting] of Object.entries(
    show.extras?.audio?.soundtrack ?? {},
  )) {
    if (setting.mode === "media" && setting.url) {
      addRef(
        `soundtrack_${slot}`,
        "global",
        `Soundtrack: ${slot}`,
        "show.soundtrack",
        setting.url,
      )
    }
  }

  for (const [name, setting] of Object.entries(
    show.extras?.audio?.effects ?? {},
  )) {
    if (setting.mode === "custom" && setting.url) {
      addRef(
        `effect_${name}`,
        "global",
        `Sound effect: ${name}`,
        "show.soundEffect",
        setting.url,
      )
    }
  }
  const pack = show.extras?.audio?.pack

  if (
    pack &&
    (!show.extras?.audio?.packId || pack.id === show.extras.audio.packId)
  ) {
    const settings = [
      ...Object.entries(pack.cues ?? {}),
      ...Object.entries(pack.soundtrack ?? {}),
      ...Object.entries(pack.effects ?? {}),
    ]

    for (const [name, setting] of settings) {
      if (setting.url) {
        addRef(
          `pack_${name}`,
          "global",
          pack.name,
          "show.soundPack",
          setting.url,
        )
      }
    }
  }

  // 4. Show media catalog associations
  if (Array.isArray(show.extras?.mediaCatalog)) {
    for (const cat of show.extras.mediaCatalog) {
      if (cat?.url) {
        addRef(
          `catalog_${cat.name}`,
          "global",
          `Show Catalog: ${cat.name}`,
          "show.mediaCatalog",
          cat.url,
        )
      }
    }
  }

  for (const url of collectThemeMediaUrls(
    show.extras?.defaults?.showTheme?.overrides,
  )) {
    addRef("show-theme", "global", quizTitle, "show.themeAsset", url)
  }
  for (const [cardId, card] of Object.entries(show.extras?.perQuestion ?? {})) {
    for (const url of collectThemeMediaUrls(card.themeOverrides?.overrides)) {
      addRef(cardId, "question", cardId, "show.themeAsset", url)
    }
  }
  for (const [cardId, card] of Object.entries(show.extras?.scenes ?? {})) {
    for (const url of collectThemeMediaUrls(card.themeOverrides?.overrides)) {
      addRef(cardId, "scene", cardId, "show.themeAsset", url)
    }
  }

  addRef(
    "show-poster",
    "global",
    quizTitle,
    "show.poster",
    show.extras?.authoring?.posterUrl,
  )

  return refs
}

/**
 * Checks whether a media asset (`name` or `/media/<name>`) is actively referenced
 * across any of the provided shows.
 */
export const findMediaReferencesAcrossShows = (
  urlOrName: string,
  shows: InspectableQuizShow[],
): CardMediaReference[] => {
  const target = normalizeMediaTarget(urlOrName)
  const matches: CardMediaReference[] = []
  for (const show of shows) {
    const refs = collectQuizMediaReferences(show)
    for (const ref of refs) {
      if (ref.url === target.url || ref.mediaName === target.name) {
        matches.push(ref)
      }
    }
  }

  return matches
}

function stripStorageId(
  record: Record<string, unknown>,
): Record<string, unknown> {
  const { id: _storageId, ...payload } = record

  return payload
}

function resolvePostDetachBaseDigest(params: {
  beforeQuizz: object
  afterQuizz: object
  extras: MediaExtras
}): string | null {
  const { beforeQuizz, afterQuizz, extras } = params
  const beforeRecord = beforeQuizz as Record<string, unknown>
  const afterRecord = afterQuizz as Record<string, unknown>

  if (
    (extras.schemaVersion !== 1 && extras.schemaVersion !== 2) ||
    typeof extras.quizId !== "string" ||
    extras.quizId.length === 0 ||
    typeof extras.baseDigest !== "string" ||
    !/^[a-f0-9]{64}$/u.test(extras.baseDigest)
  ) {
    return null
  }

  if ("id" in beforeRecord && beforeRecord.id !== extras.quizId) {
    return null
  }

  if (computeCanonicalBaseDigest(beforeRecord) === extras.baseDigest) {
    return computeCanonicalBaseDigest(afterRecord)
  }

  if (
    "id" in beforeRecord &&
    beforeRecord.id === extras.quizId &&
    computeCanonicalBaseDigest(stripStorageId(beforeRecord)) ===
      extras.baseDigest
  ) {
    return computeCanonicalBaseDigest(stripStorageId(afterRecord))
  }

  return null
}

/**
 * Pure helper that detaches all references to `urlOrName` from a single show's
 * quiz and extras (used only when an explicit force-detach delete is requested).
 */
export const detachMediaFromShowData = <
  TQuizz extends {
    questions?: Array<{
      media?: {
        type?: string
        url?: string
      } | null
    }>
  },
  TExtras extends MediaExtras,
>(
  urlOrName: string,
  quizz: TQuizz,
  extras?: TExtras | null,
): {
  quizz: TQuizz
  extras: TExtras | null | undefined
  modified: boolean
} => {
  const target = normalizeMediaTarget(urlOrName)
  let modified = false
  let baseModified = false
  const matchesTarget = (u?: string | null): boolean => {
    if (!u) {
      return false
    }

    const trimmed = u.trim()

    return (
      trimmed === target.url || extractMediaNameFromUrl(trimmed) === target.name
    )
  }
  const nextQuizz = structuredClone(quizz)

  if (Array.isArray(nextQuizz.questions)) {
    nextQuizz.questions = nextQuizz.questions.map((q) => {
      if (q.media?.url && matchesTarget(q.media.url)) {
        modified = true
        baseModified = true
        const nextQ = {
          ...q,
        }
        delete nextQ.media

        return nextQ
      }

      return q
    })
  }

  if (!extras) {
    return {
      quizz: nextQuizz,
      extras,
      modified,
    }
  }

  let nextExtras = structuredClone(extras)

  if (nextExtras.authoring && matchesTarget(nextExtras.authoring.posterUrl)) {
    delete nextExtras.authoring.posterUrl
    modified = true
  }

  for (const url of collectThemeExtrasMedia(nextExtras).filter(matchesTarget)) {
    nextExtras = detachThemeExtrasMedia(nextExtras, url)
    modified = true
  }

  if (nextExtras.perQuestion) {
    for (const pq of Object.values(nextExtras.perQuestion)) {
      if (!pq) {
        continue
      }

      if (Array.isArray(pq.answerVisuals)) {
        const beforeLen = pq.answerVisuals.length
        pq.answerVisuals = pq.answerVisuals.filter(
          (av) => !matchesTarget(av.url),
        )

        if (pq.answerVisuals.length !== beforeLen) {
          modified = true
        }
      }

      if (pq.background?.url && matchesTarget(pq.background.url)) {
        delete pq.background
        modified = true
      }

      if (pq.audioCues) {
        for (const key of [
          "showQuestion",
          "answersMusic",
          "revealResults",
        ] as const) {
          const cue = pq.audioCues[key]

          if (cue?.url && matchesTarget(cue.url)) {
            pq.audioCues[key] = {
              mode: "inherit",
              volume: cue.volume ?? 0.8,
            }
            modified = true
          }
        }
      }

      for (const effect of Object.values(pq.audioCues?.effects ?? {})) {
        if (effect.url && matchesTarget(effect.url)) {
          effect.mode = "mute"
          effect.volume = 0
          delete effect.url
          modified = true
        }
      }

      if (
        pq.interlude?.background?.url &&
        matchesTarget(pq.interlude.background.url)
      ) {
        delete pq.interlude.background
        modified = true
      }

      if (pq.interlude) {
        if (pq.interlude.song?.url && matchesTarget(pq.interlude.song.url)) {
          delete pq.interlude.song
          modified = true
        }

        const interludeObj = pq.interlude as {
          url?: string
          mediaUrl?: string
        }

        if (interludeObj.url && matchesTarget(interludeObj.url)) {
          delete interludeObj.url
          modified = true
        }

        if (interludeObj.mediaUrl && matchesTarget(interludeObj.mediaUrl)) {
          delete interludeObj.mediaUrl
          modified = true
        }
      }

      if (
        pq.questionDecoration?.lottieUrl &&
        matchesTarget(pq.questionDecoration.lottieUrl)
      ) {
        delete pq.questionDecoration.lottieUrl

        if (pq.questionDecoration.preset === "lottie") {
          pq.questionDecoration.preset = "none"
          pq.questionDecoration.enabled = false
        }

        modified = true
      }
    }
  }

  if (
    nextExtras.defaults?.questionDecoration?.lottieUrl &&
    matchesTarget(nextExtras.defaults.questionDecoration.lottieUrl)
  ) {
    delete nextExtras.defaults.questionDecoration.lottieUrl

    if (nextExtras.defaults.questionDecoration.preset === "lottie") {
      nextExtras.defaults.questionDecoration.preset = "none"
      nextExtras.defaults.questionDecoration.enabled = false
    }

    modified = true
  }

  if (nextExtras.scenes) {
    for (const scene of Object.values(nextExtras.scenes)) {
      if (!scene) {
        continue
      }

      if (
        "mediaUrl" in scene &&
        typeof scene.mediaUrl === "string" &&
        matchesTarget(scene.mediaUrl)
      ) {
        delete (
          scene as {
            mediaUrl?: string
          }
        ).mediaUrl
        modified = true
      }

      if (
        "lottieUrl" in scene &&
        typeof scene.lottieUrl === "string" &&
        matchesTarget(scene.lottieUrl)
      ) {
        delete (
          scene as {
            lottieUrl?: string
          }
        ).lottieUrl
        modified = true
      }

      if (
        "overlayAnimations" in scene &&
        Array.isArray(scene.overlayAnimations)
      ) {
        const beforeLen = scene.overlayAnimations.length
        const filtered = scene.overlayAnimations
          .filter((overlay) => !matchesTarget(overlay?.assetUrl))
          .map((overlay, idx) => ({
            ...overlay,
            order: idx,
          }))

        if (filtered.length !== beforeLen) {
          ;(
            scene as {
              overlayAnimations?: typeof filtered
            }
          ).overlayAnimations = filtered
          modified = true
        }
      }

      if (
        scene.kind === "transition" &&
        scene.birthday?.kind === "tribute" &&
        scene.birthday.imageUrl &&
        matchesTarget(scene.birthday.imageUrl)
      ) {
        delete scene.birthday.imageUrl
        modified = true
      }

      if (
        scene.kind === "transition" &&
        scene.perfectPair?.kind === "tribute" &&
        scene.perfectPair.imageUrl &&
        matchesTarget(scene.perfectPair.imageUrl)
      ) {
        delete scene.perfectPair.imageUrl
        modified = true
      }

      if (
        scene.kind === "transition" &&
        scene.throughTheYearsPhoto &&
        matchesTarget(scene.throughTheYearsPhoto)
      ) {
        delete scene.throughTheYearsPhoto
        modified = true
      }

      if (scene.background?.url && matchesTarget(scene.background.url)) {
        delete scene.background
        modified = true
      }

      if (scene.audio?.url && matchesTarget(scene.audio.url)) {
        scene.audio = {
          mode: "inherit",
          volume: 0.8,
          loop: false,
          effects: scene.audio.effects,
        }
        modified = true
      }

      for (const effect of Object.values(scene.audio?.effects ?? {})) {
        if (effect.url && matchesTarget(effect.url)) {
          effect.mode = "mute"
          effect.volume = 0
          delete effect.url
          modified = true
        }
      }
    }
  }

  if (nextExtras.audio?.cues) {
    for (const cueCfg of Object.values(nextExtras.audio.cues)) {
      if (cueCfg?.url && matchesTarget(cueCfg.url)) {
        cueCfg.source = "default"
        delete cueCfg.url
        modified = true
      }
    }
  }

  for (const setting of Object.values(nextExtras.audio?.soundtrack ?? {})) {
    if (setting.url && matchesTarget(setting.url)) {
      setting.mode = "mute"
      delete setting.url
      modified = true
    }
  }

  for (const settings of [
    nextExtras.audio?.effects,
    nextExtras.audio?.pack?.effects,
  ]) {
    for (const setting of Object.values(settings ?? {})) {
      if (setting.url && matchesTarget(setting.url)) {
        setting.mode = "mute"
        delete setting.url
        modified = true
      }
    }
  }
  for (const setting of Object.values(
    nextExtras.audio?.pack?.soundtrack ?? {},
  )) {
    if (setting.url && matchesTarget(setting.url)) {
      setting.mode = "mute"
      delete setting.url
      modified = true
    }
  }
  for (const setting of Object.values(nextExtras.audio?.pack?.cues ?? {})) {
    if (setting.url && matchesTarget(setting.url)) {
      setting.source = "default"
      setting.enabled = false
      delete setting.url
      modified = true
    }
  }

  if (Array.isArray(nextExtras.mediaCatalog)) {
    const before = nextExtras.mediaCatalog.length
    nextExtras.mediaCatalog = nextExtras.mediaCatalog.filter(
      (item) => !matchesTarget(item.url) && item.name !== target.name,
    )

    if (nextExtras.mediaCatalog.length !== before) {
      modified = true
    }
  }

  if (baseModified) {
    const nextDigest = resolvePostDetachBaseDigest({
      beforeQuizz: quizz,
      afterQuizz: nextQuizz,
      extras,
    })

    if (nextDigest !== null) {
      Object.assign(nextExtras, { baseDigest: nextDigest })
    }
  }

  return {
    quizz: nextQuizz,
    extras: nextExtras,
    modified,
  }
}
