import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useState,
  type PropsWithChildren,
} from "react"
import { FlaskConical } from "lucide-react"
import type { TimelineItemKind } from "@razzia/extensions/core"
import { getTimelineKindOptions } from "@razzia/extensions/editor"
import { useQuizzEditor } from "@razzia/web/features/quizz/contexts/quizz-editor-context"

interface StudioNextUi {
  addKind: TimelineItemKind
  setAddKind: (kind: TimelineItemKind) => void
  catalogueOpen: boolean
  setCatalogueOpen: (open: boolean) => void
  reviewLabel: string | null
}

const UiContext = createContext<StudioNextUi | null>(null)
const kinds = new Set(
  getTimelineKindOptions((key) => key).map((item) => item.value),
)
let reviewRequest: Promise<string | null> | undefined = undefined

function readReviewEnvironment() {
  reviewRequest ??= fetch("/api/review-environment", { cache: "no-store" })
    .then(async (response): Promise<unknown> =>
      response.ok ? response.json() : null,
    )
    .then((value: unknown) => {
      if (
        value &&
        typeof value === "object" &&
        "review" in value &&
        value.review === true &&
        "label" in value &&
        typeof value.label === "string"
      ) {
        return value.label.slice(0, 180)
      }

      return null
    })
    .catch(() => null)

  return reviewRequest
}

/** View preferences survive changing the selected question/scene, without altering saved content. */
export function StudioNextUiProvider({ children }: PropsWithChildren) {
  const { quizzId } = useQuizzEditor()
  const storageKey = `tadazz.studio.add-kind:${quizzId ?? "new"}`
  const [addKind, updateAddKind] = useState<TimelineItemKind>(() => {
    try {
      const saved = sessionStorage.getItem(storageKey)

      return saved && kinds.has(saved) ? (saved as TimelineItemKind) : "quiz"
    } catch {
      return "quiz"
    }
  })
  const [catalogueOpen, setCatalogueOpen] = useState(false)
  const [reviewLabel, setReviewLabel] = useState<string | null>(null)

  useEffect(() => {
    let active = true
    void readReviewEnvironment().then((label) => {
      if (active) {
        setReviewLabel(label)
      }
    })

    return () => {
      active = false
    }
  }, [])

  const value = useMemo(
    () => ({
      addKind,
      setAddKind(kind: TimelineItemKind) {
        if (!kinds.has(kind)) {
          return
        }

        updateAddKind(kind)

        try {
          sessionStorage.setItem(storageKey, kind)
        } catch {
          /* Preference storage is optional. */
        }
      },
      catalogueOpen,
      setCatalogueOpen,
      reviewLabel,
    }),
    [addKind, catalogueOpen, reviewLabel, storageKey],
  )

  return <UiContext.Provider value={value}>{children}</UiContext.Provider>
}

export function useStudioNextUi() {
  const value = useContext(UiContext)

  if (!value) {
    throw new Error("StudioNextUiProvider is required")
  }

  return value
}

export function StudioNextReviewNotice() {
  const { reviewLabel } = useStudioNextUi()

  return reviewLabel ? (
    <div
      className="studio-next-review-notice"
      role="status"
      data-testid="studio-review-notice"
    >
      <FlaskConical size={15} aria-hidden="true" />
      <span title={reviewLabel}>Review</span>
    </div>
  ) : null
}
