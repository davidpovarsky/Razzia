import type { UploadedMedia } from "@razzia/common/types/game"
import {
  mediaLibraryMetadataSchema,
  ownedMediaPath,
  type MediaLibraryMetadata,
  resolveSoundPack,
  isLegacyShowRollback,
  resolveShowTheme,
} from "@razzia/extensions/core"
import {
  reconcileDeletedEditorMedia,
  collectEditorMediaUrls,
} from "@razzia/extensions/editor"
import { useFormContext } from "react-hook-form"
import {
  type QuizzFormValues,
  useQuizzEditor,
} from "@razzia/web/features/quizz/contexts/quizz-editor-context"
import { useUploadMedia } from "@razzia/web/features/quizz/hooks/useUploadMedia"
import { deleteMedia, mediaKeys } from "@razzia/web/features/quizz/queries"
import { ApiError } from "@razzia/web/lib/api"
import { useMutation, useQueryClient } from "@tanstack/react-query"
import { useMemo, useState } from "react"
import toast from "react-hot-toast"
import { useTranslation } from "react-i18next"

import { buildBuiltinMedia } from "./media-library-model"

export function useMediaLibraryExtensions(
  acceptType?: "image" | "video" | "audio" | "all",
) {
  const { quizzId, questions, updateQuestion, extras, setExtras } =
    useQuizzEditor()
  const { getValues } = useFormContext<QuizzFormValues>()
  const [pendingForceDeleteItem, setPendingForceDeleteItem] =
    useState<UploadedMedia | null>(null)
  const queryClient = useQueryClient()
  const { t, i18n } = useTranslation()
  const themeDefaults =
    extras && "defaults" in extras ? extras.defaults : undefined
  const BUILT_IN_MEDIA = useMemo(
    () =>
      buildBuiltinMedia({
        theme: resolveShowTheme({
          selection: themeDefaults?.showTheme,
          role: "manager",
        }).definition,
        pack: resolveSoundPack(extras?.audio),
        translate: (key) => t(key),
        locale: i18n.resolvedLanguage ?? "en",
        legacy: isLegacyShowRollback(themeDefaults),
      }),
    [themeDefaults, extras?.audio, t, i18n.resolvedLanguage],
  )

  const handleUploadedItem = async (
    uploaded: UploadedMedia & { library?: MediaLibraryMetadata },
  ): Promise<boolean> => {
    const catalogItem = {
      name: uploaded.name,
      url: uploaded.url,
      type: uploaded.type,
      addedAt: Date.now(),
      ...(uploaded.library !== undefined
        ? { library: mediaLibraryMetadataSchema.parse(uploaded.library) }
        : {}),
    }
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
        currentCatalog.unshift(catalogItem)
      } else if (catalogItem.library !== undefined) {
        const index = currentCatalog.findIndex(
          (item) => item.url === uploaded.url && item.name === uploaded.name,
        )

        if (index >= 0) {
          currentCatalog[index] = {
            ...currentCatalog[index],
            library: catalogItem.library,
          }
        }
      }

      return {
        ...prev,
        mediaCatalog: currentCatalog,
      }
    })

    if (quizzId) {
      const token = localStorage.getItem("token")

      try {
        const response = await fetch("/api/extensions/media/associate", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
          },
          body: JSON.stringify({
            quizId: quizzId,
            item: catalogItem,
          }),
        })

        if (!response.ok) {
          throw new Error("Media association failed")
        }
      } catch {
        toast.error(t("extensions:mediaLibrary.metadataSaveFailed"))

        return false
      }
    }

    return true
  }

  const { upload, pendingCount } = useUploadMedia((uploaded) => {
    void handleUploadedItem(uploaded)
  }, acceptType)

  const reconcileDeletedMediaInEditor = (item: UploadedMedia) => {
    getValues("questions").forEach((question, index) => {
      const url = question.media?.url

      if (url && (ownedMediaPath(url) ?? url) === item.url) {
        updateQuestion(index, { media: undefined })
      }
    })

    setExtras((current) => reconcileDeletedEditorMedia(current, item))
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
    BUILT_IN_MEDIA,
    upload,
    pendingCount,
    usedUrlsInShow,
    pendingForceDeleteItem,
    setPendingForceDeleteItem,
    handleUploadedItem,
    handleDelete,
    handleConfirmForceDelete,
  }
}
