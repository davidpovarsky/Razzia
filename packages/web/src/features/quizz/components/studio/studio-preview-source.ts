import { useMemo } from "react"
import { useFormContext, useWatch } from "react-hook-form"
import { useTranslation } from "react-i18next"
import { useQuery } from "@tanstack/react-query"
import {
  resolvePresentationLocale,
  createDefaultShowTheme,
  isQuizExtrasV2,
  nativeBundleToAuthoredShow,
  resolveShowTheme,
  sequenceAppearanceReferences,
  resolveSequenceAppearance,
  mergeApplicationThemeContexts,
  compositionSelectionKey,
  type ApplicationPackagePreview,
  showThemeSelectionSchema,
  tadaShowV1Schema,
} from "@razzia/extensions/core"
import {
  loadStudioPreviewAdmission,
  studioPreviewMediaUrls,
} from "@razzia/extensions/presentation"
import { getClientId } from "@razzia/web/lib/session"
import {
  useQuizzEditor,
  type QuizzFormValues,
} from "../../contexts/quizz-editor-context"
import { useStudioEditor } from "./studio-editor-context"
import { useInstalledThemeCatalog } from "./installed-theme-catalog"

function useStudioThemeAdmission(
  source: ReturnType<typeof nativeBundleToAuthoredShow> | null,
) {
  const themeRegistry = useInstalledThemeCatalog()
  const accountId = getClientId()
  const selection = useMemo(
    () =>
      showThemeSelectionSchema.parse(
        source?.defaults?.showTheme ?? createDefaultShowTheme(),
      ),
    [source?.defaults?.showTheme],
  )
  const pin = source?.defaults?.showComposition
  const theme = useMemo(
    () =>
      resolveShowTheme({ selection, registry: themeRegistry, role: "manager" }),
    [selection, themeRegistry],
  )
  const mediaUrls = useMemo(() => studioPreviewMediaUrls(source), [source])
  const references = useMemo(
    () =>
      source ? sequenceAppearanceReferences(source.defaults, source.cards) : [],
    [source],
  )
  const requiredReferences = useMemo(
    () =>
      references.filter(
        ({ selection: referenceSelection, composition }) =>
          composition ??
          (referenceSelection &&
            themeRegistry.get(referenceSelection.id, referenceSelection.version)
              ?.kind === "sandboxed-react"),
      ),
    [references, themeRegistry],
  )
  const required = requiredReferences.length > 0
  const unresolved = references.some(
    ({ selection: referenceSelection }) =>
      referenceSelection &&
      !themeRegistry.get(referenceSelection.id, referenceSelection.version),
  )
  const query = useQuery({
    queryKey: [
      "studio-preview-admission",
      accountId,
      requiredReferences,
      mediaUrls,
    ],
    enabled: Boolean(
      source &&
      accountId &&
      required &&
      !unresolved &&
      !theme.diagnostics.length,
    ),
    queryFn: async ({ signal }) => {
      const abort = AbortSignal.any([signal, AbortSignal.timeout(30_000)])
      const contexts: ApplicationPackagePreview[] = []
      const appearances: Record<
        string,
        NonNullable<
          Awaited<ReturnType<typeof loadStudioPreviewAdmission>>["appearance"]
        >
      > = {}
      const loadReference = async (index: number): Promise<void> => {
        const reference = requiredReferences.at(index)

        if (!reference) {
          return
        }

        const selected = reference.selection ?? createDefaultShowTheme()
        const admission = await loadStudioPreviewAdmission({
          accountId,
          selection: selected,
          pin: reference.composition,
          registry: themeRegistry,
          mediaUrls,
          signal: abort,
        })

        if (admission.appearance && reference.composition) {
          appearances[compositionSelectionKey(reference.composition)] =
            admission.appearance
        }

        if (admission.packageContext && !("kind" in admission.packageContext)) {
          contexts.push(admission.packageContext)
        }

        return loadReference(index + 1)
      }
      await loadReference(0)

      return {
        appearance: pin ? appearances[compositionSelectionKey(pin)] : undefined,
        appearances,
        packageContext: mergeApplicationThemeContexts(contexts),
      }
    },
    staleTime: 180_000,
    gcTime: 0,
    retry: false,
    // Package runtime grants expire after five minutes; renew through the owner.
    refetchInterval: required ? 240_000 : false,
  })
  const admittedAppearance = query.data?.appearance
  const appearance = useMemo(
    () =>
      admittedAppearance
        ? {
            ...admittedAppearance,
            document: { ...admittedAppearance.document, selection },
          }
        : undefined,
    [admittedAppearance, selection],
  )
  const admittedAppearances = query.data?.appearances
  const appearances = useMemo(() => {
    if (!admittedAppearances) {
      return undefined
    }

    return pin && appearance
      ? {
          ...admittedAppearances,
          [compositionSelectionKey(pin)]: appearance,
        }
      : admittedAppearances
  }, [admittedAppearances, pin, appearance])
  const resolveAdmission = () => {
    if (unresolved || theme.diagnostics.length) {
      return {
        status: "unavailable" as const,
        reason: "preview-theme-unavailable",
      }
    }

    if (required && !accountId) {
      return {
        status: "unavailable" as const,
        reason: "preview-account-unavailable",
      }
    }

    if (required && query.isError) {
      return {
        status: "unavailable" as const,
        reason:
          query.error instanceof Error
            ? query.error.message
            : "preview-admission-unavailable",
      }
    }

    if (required && !query.data) {
      return { status: "loading" as const }
    }

    return { status: "ready" as const }
  }
  const admission = resolveAdmission()

  return {
    themeRegistry,
    appearance: admission.status === "ready" ? appearance : undefined,
    packageContext:
      admission.status === "ready" ? query.data?.packageContext : undefined,
    appearances: admission.status === "ready" ? appearances : undefined,
    admission,
  }
}

/** A provisional view of incomplete drafts. Placeholders never enter saved content. */
export function provisionalStudioSource<
  T extends ReturnType<typeof nativeBundleToAuthoredShow>,
>(input: T, locale = "en"): T {
  const source = structuredClone(input)
  const hebrew = locale.startsWith("he")
  source.title ||= hebrew ? "המופע שלי" : "My show"
  for (const card of source.cards) {
    if (card.kind === "quiz" || card.kind === "survey") {
      card.question ||= hebrew ? "השאלה שלך כאן" : "Your question here"
      card.answers = card.answers.map((answer, index) => ({
        ...answer,
        text:
          answer.text ||
          (hebrew ? `תשובה ${index + 1}` : `Answer ${index + 1}`),
        ...(answer.imageUrl && !answer.alt
          ? { alt: hebrew ? "תמונת תשובה" : "Answer image" }
          : {}),
      }))
    } else if (card.kind === "opening" || card.kind === "closing") {
      if (card.kind === "opening") {
        card.title ||= hebrew ? "ברוכים הבאים" : "Welcome"
      } else {
        card.title ||= hebrew ? "תודה שהשתתפתם" : "Thanks for playing"
      }
    }
  }

  return source
}

export function useStudioPreviewSource() {
  const { i18n } = useTranslation()
  const { extras, questionIds, gameMode } = useQuizzEditor()
  const { timeline, scenes, defaults, selectedTimelineIndex } =
    useStudioEditor()
  const { control } = useFormContext<QuizzFormValues>()
  const questions = useWatch({ control, name: "questions" })
  const subject = useWatch({ control, name: "subject" })
  const locale = resolvePresentationLocale(
    defaults.presentationLocale,
    i18n.resolvedLanguage ?? i18n.language,
  )
  const source = useMemo(() => {
    if (!extras) {
      return null
    }

    try {
      return provisionalStudioSource(
        nativeBundleToAuthoredShow(
          {
            quizz: { subject, questions, gameMode },
            extras: isQuizExtrasV2(extras)
              ? { ...extras, timeline, scenes, defaults, questionIds }
              : extras,
          },
          { includePrivateRoster: false },
        ),
        locale,
      )
    } catch {
      return null
    }
  }, [
    extras,
    questionIds,
    gameMode,
    timeline,
    scenes,
    defaults,
    questions,
    subject,
    locale,
  ])
  const keys = useMemo(() => {
    let question = 0,
      scene = 0
    const generatedKeys: string[] = []

    for (const item of timeline) {
      if (item.kind === "question") {
        question += 1
        generatedKeys.push(`Q${String(question).padStart(2, "0")}`)
      } else {
        scene += 1
        generatedKeys.push(
          `${item.kind.toUpperCase()}_${String(scene).padStart(2, "0")}`,
        )
      }
    }

    return generatedKeys
  }, [timeline])
  const admission = useStudioThemeAdmission(source)
  const active = source
    ? resolveSequenceAppearance(
        source.defaults,
        source.cards,
        selectedTimelineIndex,
      )
    : undefined
  const activePin = active?.composition
  const appearance = activePin
    ? admission.appearances?.[compositionSelectionKey(activePin)]
    : undefined

  return { source, keys, locale, timeline, ...admission, appearance }
}

/** Complete catalogue fixtures, kept separate from the author's game. */
export function useStudioCatalogueSource() {
  const { defaults } = useStudioEditor()
  const { i18n } = useTranslation()
  const locale = resolvePresentationLocale(
    defaults.presentationLocale,
    i18n.resolvedLanguage ?? i18n.language,
  )
  const registry = useInstalledThemeCatalog()
  const source = useMemo(() => {
    const he = locale.startsWith("he")
    const theme = resolveShowTheme({
      selection: defaults.showTheme,
      role: "manager",
      registry,
    }).definition
    const catalogueImage = theme.assets.find(
      (asset) => asset.id === theme.posterAssetId,
    )?.url
    const words = he
      ? ["ירושלים", "חיפה", "תל אביב", "באר שבע"]
      : ["Jerusalem", "Haifa", "Tel Aviv", "Beersheba"]
    const question = {
      question: he
        ? "איזו עיר הכי מסקרנת אתכם?"
        : "Which city would you explore?",
      answers: words.map((text) => ({ text, display: "text" })),
      timeSeconds: 20,
    }

    return tadaShowV1Schema.parse({
      format: "tada-show",
      version: 1,
      title: he ? "קטלוג רכיבים חיים" : "Live component catalogue",
      defaults: {
        showTheme: defaults.showTheme,
        showComposition: defaults.showComposition,
        presentationLocale: defaults.presentationLocale,
      },
      cards: [
        { ...question, key: "CAT_QUIZ", kind: "quiz", correctAnswers: [1] },
        { ...question, key: "CAT_SURVEY", kind: "survey" },
        {
          key: "CAT_MEDIA",
          kind: "media",
          mediaType: "image",
          mediaUrl: catalogueImage ?? "/tadazz-show/v4/tadazz-brand-logo.png",
          title: he ? "תמונה שמספרת סיפור" : "A picture tells a story",
        },
        {
          key: "CAT_ANIMATION",
          kind: "animation",
          preset: "spotlight",
          title: he ? "מוכנים לסיבוב הבא?" : "Ready for the next round?",
        },
        {
          key: "CAT_TRANSITION",
          kind: "transition",
          title: he ? "סיבוב שני" : "Round two",
          description: he
            ? "מגלים דברים חדשים יחד"
            : "Discover something new together",
        },
        {
          key: "CAT_OPENING",
          kind: "opening",
          title: he ? "ברוכים הבאים למופע" : "Welcome to the show",
          subtitle: he
            ? "רגעים גדולים מתחילים כאן"
            : "Great moments start here",
        },
        {
          key: "CAT_CLOSING",
          kind: "closing",
          title: he ? "הייתם נהדרים!" : "You were wonderful!",
          subtitle: he ? "נתראה במופע הבא" : "See you at the next show",
        },
        {
          key: "CAT_COUNTDOWN",
          kind: "countdown",
          durationSeconds: 10,
          title: he ? "מתחילים בעוד רגע" : "Starting soon",
        },
        {
          key: "CAT_LEADERBOARD",
          kind: "leaderboard",
          title: he ? "טבלת המובילים" : "Leaderboard",
        },
        {
          key: "CAT_INTERIM",
          kind: "interimResults",
          title: he ? "תמונת המצב" : "The scores so far",
        },
        {
          key: "CAT_RECAP",
          kind: "answerRecap",
          startQuestionKey: "CAT_QUIZ",
          title: he ? "מה גילינו?" : "What did we discover?",
        },
      ],
    })
  }, [
    defaults.showTheme,
    defaults.showComposition,
    defaults.presentationLocale,
    locale,
    registry,
  ])
  const admission = useStudioThemeAdmission(source)

  return {
    source,
    keys: source.cards.map((card) => card.key),
    locale,
    timeline: undefined,
    ...admission,
  }
}
