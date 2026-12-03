import type { UploadedMedia } from "@razzia/common/types/game"
import {
  BUILT_IN_SOUNDS_LIST,
  PLATFORM_AUDIO_ASSETS,
  resolveSoundPack,
  isLegacyShowRollback,
  resolveShowTheme,
} from "@razzia/extensions/core"
import {
  reconcileDeletedEditorMedia,
  collectEditorMediaUrls,
} from "@razzia/extensions/editor"
import { useQuizzEditor } from "@razzia/web/features/quizz/contexts/quizz-editor-context"
import { useUploadMedia } from "@razzia/web/features/quizz/hooks/useUploadMedia"
import { deleteMedia, mediaKeys } from "@razzia/web/features/quizz/queries"
import { ApiError } from "@razzia/web/lib/api"
import { useMutation, useQueryClient } from "@tanstack/react-query"
import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import toast from "react-hot-toast"
import { useTranslation } from "react-i18next"

const LEGACY_BUILT_IN_SOUNDS = BUILT_IN_SOUNDS_LIST

export function useMediaLibraryExtensions(
  acceptType?: "image" | "video" | "audio" | "all",
  allowedBuiltinUrls?: readonly string[],
) {
  const { quizzId, questions, updateQuestion, extras, setExtras } =
    useQuizzEditor()
  const [pendingForceDeleteItem, setPendingForceDeleteItem] =
    useState<UploadedMedia | null>(null)
  const previewAudioRef = useRef<HTMLAudioElement | null>(null)
  const [playingBuiltinUrl, setPlayingBuiltinUrl] = useState<string | null>(
    null,
  )
  const queryClient = useQueryClient()
  const { t } = useTranslation()
  const releasePreviewAudio = useCallback(() => {
    const player = previewAudioRef.current
    // Relinquish ownership before stopping: already queued callbacks cannot
    // reset a later preview or update an unmounted component.
    previewAudioRef.current = null

    if (player) {
      player.onended = null
      player.onerror = null
      player.pause()
      player.currentTime = 0
      player.removeAttribute("src")
    }
  }, [])
  useEffect(() => releasePreviewAudio, [releasePreviewAudio])
  const themeDefaults =
    extras && "defaults" in extras ? extras.defaults : undefined
  const BUILT_IN_SOUNDS = useMemo(() => {
    const theme = resolveShowTheme({
      selection: themeDefaults?.showTheme,
      role: "manager",
    })
    const eventsByAsset = new Map<string, string>()
    for (const [event, spec] of Object.entries(theme.definition.audioEvents)) {
      for (const variant of spec.variants) {
        if (variant.assetId && !eventsByAsset.has(variant.assetId)) {
          eventsByAsset.set(variant.assetId, event)
        }
      }
    }
    const legacySounds = LEGACY_BUILT_IN_SOUNDS.map((sound) => ({
      ...sound,
      label: t(
        `extensions:audio.cue${sound.cueId.charAt(0).toUpperCase()}${sound.cueId.slice(1)}`,
      ),
    }))
    const sounds = isLegacyShowRollback(themeDefaults)
      ? legacySounds
      : theme.definition.assets.flatMap((asset) => {
          const event = eventsByAsset.get(asset.id)

          return asset.kind === "audio" && event
            ? [
                {
                  name: asset.id,
                  url: asset.url,
                  type: "audio" as const,
                  label: t(`extensions:themes.audio.${event}`),
                },
              ]
            : []
        })

    const pack = resolveSoundPack(extras?.audio)
    const platformSounds = [
      ...legacySounds,
      ...PLATFORM_AUDIO_ASSETS.map((asset) => ({
        name: asset.url.split("/").at(-1) ?? asset.assetId,
        label:
          asset.key === "voting"
            ? t("extensions:audioPacks.slots.voting")
            : t(`extensions:audioPacks.slots.${asset.key}`),
        url: asset.url,
        type: "audio" as const,
      })),
      ...Object.entries(pack.soundtrack).flatMap(([slot, setting]) =>
        setting.url
          ? [
              {
                name: setting.url.split("/").at(-1) ?? slot,
                label: `${pack.name} · ${t(`extensions:audioPacks.slots.${slot}`)}`,
                url: setting.url,
                type: "audio" as const,
              },
            ]
          : [],
      ),
      ...Object.entries(pack.effects).flatMap(([event, setting]) =>
        setting.url
          ? [
              {
                name: setting.url.split("/").at(-1) ?? event,
                label: t(`extensions:audioPacks.events.${event}`),
                url: setting.url,
                type: "audio" as const,
              },
            ]
          : [],
      ),
    ]
    const all = [...platformSounds, ...sounds].filter(
      (sound, index, items) =>
        items.findIndex((item) => item.url === sound.url) === index,
    )

    return allowedBuiltinUrls
      ? all.filter((sound) => allowedBuiltinUrls.includes(sound.url))
      : all
  }, [themeDefaults, extras?.audio, allowedBuiltinUrls, t])

  const handleUploadedItem = (uploaded: UploadedMedia) => {
    setExtras((prev) => {
      if (!prev) {
        return prev
      }

      const currentCatalog = prev.mediaCatalog ? [...prev.mediaCatalog] : []

      if (
        !currentCatalog.some(
          (c) => c.url === uploaded.url || c.name === uploaded.name,
        )
      ) {
        currentCatalog.unshift({
          name: uploaded.name,
          url: uploaded.url,
          type: uploaded.type,
          addedAt: Date.now(),
        })
      }

      return {
        ...prev,
        mediaCatalog: currentCatalog,
      }
    })

    if (quizzId) {
      const token = localStorage.getItem("token")
      fetch("/api/extensions/media/associate", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
          quizId: quizzId,
          item: {
            name: uploaded.name,
            url: uploaded.url,
            type: uploaded.type,
            addedAt: Date.now(),
          },
        }),
      }).catch(() => undefined)
    }
  }

  const { upload, pendingCount } = useUploadMedia(
    handleUploadedItem,
    acceptType,
  )

  const reconcileDeletedMediaInEditor = (item: UploadedMedia) => {
    // 1. Clear matching base question media
    questions.forEach((question, index) => {
      if (question.media?.url === item.url) {
        updateQuestion(index, { media: undefined })
      }
    })

    const reconciled = reconcileDeletedEditorMedia(extras, item)

    if (reconciled !== extras) {
      setExtras(reconciled)
    }
  }

  const { mutate: remove } = useMutation({
    mutationFn: ({ item, detach }: { item: UploadedMedia; detach?: boolean }) =>
      deleteMedia(item.name, { detach }),
    onSuccess: (_, { item }) => {
      setPendingForceDeleteItem(null)
      reconcileDeletedMediaInEditor(item)
      queryClient.invalidateQueries({ queryKey: mediaKeys.all })
    },
    onError: (error, { item }) => {
      if (
        error instanceof ApiError &&
        (error.key === "extensions:mediaLibrary.deleteBlockedDesc" ||
          error.key.includes("deleteBlocked"))
      ) {
        setPendingForceDeleteItem(item)

        return
      }

      toast.error(
        t(error instanceof ApiError ? error.key : "errors:media.notFound"),
      )
    },
  })

  const usedUrlsInShow = useMemo(
    () => collectEditorMediaUrls(questions, extras),
    [questions, extras],
  )

  const stopPreviewAudio = useCallback(() => {
    releasePreviewAudio()
    setPlayingBuiltinUrl(null)
  }, [releasePreviewAudio])

  const toggleBuiltinPreview = (url: string) => {
    if (playingBuiltinUrl === url) {
      stopPreviewAudio()

      return
    }

    stopPreviewAudio()

    try {
      const audio = new Audio(url)
      previewAudioRef.current = audio
      setPlayingBuiltinUrl(url)
      const finishPreview = () => {
        if (previewAudioRef.current === audio) {
          stopPreviewAudio()
        }
      }
      audio.onended = finishPreview
      audio.onerror = finishPreview
      void audio
        .play()
        .then(() => {
          if (previewAudioRef.current !== audio) {
            audio.pause()
          }
        })
        .catch(finishPreview)
    } catch {
      stopPreviewAudio()
    }
  }

  const handleDelete = (item: UploadedMedia) => () => {
    remove({ item, detach: false })
  }

  const handleConfirmForceDelete = () => {
    if (!pendingForceDeleteItem) {
      return
    }

    remove({ item: pendingForceDeleteItem, detach: true })
  }

  return {
    BUILT_IN_SOUNDS,
    upload,
    pendingCount,
    usedUrlsInShow,
    pendingForceDeleteItem,
    setPendingForceDeleteItem,
    playingBuiltinUrl,
    stopPreviewAudio,
    toggleBuiltinPreview,
    handleUploadedItem,
    handleDelete,
    handleConfirmForceDelete,
  }
}
