import type { QuizzWithId } from "@razzia/common/types/game"
import {
  computeCanonicalBaseDigest,
  createDefaultQuizExtrasV2,
  isQuizExtrasV2,
  quizExtrasV2Schema,
} from "@razzia/extensions/core"
import type { CompositeQuizResponse } from "@razzia/extensions/editor"
import { InstalledThemeCatalogProvider } from "@razzia/web/features/quizz/components/studio/installed-theme-catalog"
import {
  StudioEditorProvider,
  useStudioEditor,
} from "@razzia/web/features/quizz/components/studio/studio-editor-context"
import { useCompositeQuizzSave } from "@razzia/web/features/quizz/components/studio/use-composite-quizz-save"
import {
  QuizzEditorProvider,
  useQuizzEditor,
  type QuizzFormValues,
} from "@razzia/web/features/quizz/contexts/quizz-editor-context"
import "@razzia/web/i18n"
import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  RouterProvider,
} from "@tanstack/react-router"
import { startTransition, Suspense, useEffect, useState } from "react"
import { createRoot } from "react-dom/client"
import { useFormContext } from "react-hook-form"

const quiz: QuizzWithId = {
  id: "autosave-committed-render-fixture",
  gameMode: "quiz",
  subject: "Autosave committed snapshot",
  questions: [
    {
      type: "single",
      question: "Which snapshot has committed?",
      answers: ["The committed snapshot", "The suspended snapshot"],
      solutions: [0],
      cooldown: 5,
      time: 20,
    },
  ],
}
const initialValues: QuizzFormValues = {
  gameMode: quiz.gameMode,
  subject: quiz.subject,
  questions: quiz.questions,
}
const baseDigest = computeCanonicalBaseDigest(initialValues)
const initialExtras = quizExtrasV2Schema.parse({
  ...createDefaultQuizExtrasV2(
    quiz.id,
    ["a176877e-bab9-4df1-99ab-a44ee34db338"],
    baseDigest,
  ),
  authoring: { showNote: "baseline" },
})
const initialComposite: CompositeQuizResponse = {
  quizId: quiz.id,
  exists: true,
  extras: initialExtras,
  baseDigest,
}

interface CommittedObservation {
  note: string | null
  canSave: boolean
  isSaving: boolean
  dirty: boolean
  formDirty: boolean
  snapshotReady: boolean
  at: number
}

export interface AutosaveFixtureObservation {
  mounted: boolean
  suspendedAfterSaveHook: boolean
  suspendedAtCommit: number | null
  commitCount: number
  committedNotes: Array<string | null>
  committed: CommittedObservation | null
}

interface AutosaveFixtureBridge {
  initialComposite: () => CompositeQuizResponse
  expectedValues: () => QuizzFormValues
  observe: () => AutosaveFixtureObservation
}

declare global {
  interface Window {
    __tadazzAutosaveFixture?: AutosaveFixtureBridge
  }
}

const observations: AutosaveFixtureObservation = {
  mounted: false,
  suspendedAfterSaveHook: false,
  suspendedAtCommit: null,
  commitCount: 0,
  committedNotes: [],
  committed: null,
}
const suspendedB = Promise.withResolvers<void>()
let releaseB = false
const suspenseGate: PromiseLike<void> = {
  then(onFulfilled, onRejected) {
    // React subscribes only after the gate below was thrown after the real
    // save hook. This test-only observation never publishes a save callback.
    observations.suspendedAfterSaveHook = true
    observations.suspendedAtCommit = observations.commitCount

    return suspendedB.promise.then(onFulfilled, onRejected)
  },
}

window.__tadazzAutosaveFixture = {
  initialComposite: () => structuredClone(initialComposite),
  expectedValues: () => structuredClone(initialValues),
  observe: () => structuredClone(observations),
}

// This synthetic client-only identity is never sent to a real server. The
// dedicated Playwright case intercepts the exact catalog/composite endpoints
// and rejects every other API request.
localStorage.setItem(
  "token",
  [
    "autosave-fixture",
    btoa(
      JSON.stringify({
        sub: "autosave-fixture-owner",
        role: "manager",
        exp: 4_102_444_800,
      }),
    ),
    "not-a-server-credential",
  ].join("."),
)

function SaveProbe() {
  // The suspension point below is deliberately after the real production hook.
  const save = useCompositeQuizzSave()
  const { extras, setExtras } = useQuizzEditor()
  const { captureStudioSnapshot } = useStudioEditor()
  const {
    formState: { isDirty: formDirty },
  } = useFormContext<QuizzFormValues>()
  const note = extras && isQuizExtrasV2(extras)
    ? (extras.authoring?.showNote ?? null)
    : null
  const snapshotReady = captureStudioSnapshot() !== null

  useEffect(() => {
    observations.mounted = true

    return () => {
      observations.mounted = false
    }
  }, [])

  // This observer runs after the real hook's timer Effect in the same component.
  // It records committed state only and never chooses or invokes a save callback.
  useEffect(() => {
    observations.commitCount += 1

    if (observations.committed?.note !== note) {
      observations.committedNotes.push(note)
    }

    observations.committed = {
      note,
      canSave: save.canSave,
      isSaving: save.isSaving,
      dirty: save.hasUnsavedChanges,
      formDirty,
      snapshotReady,
      at: Date.now(),
    }
  })

  if (note === "B" && !releaseB) {
    throw suspenseGate
  }

  const editNote = (next: string) => {
    setExtras((previous) => {
      if (!previous || !isQuizExtrasV2(previous)) {
        throw new Error("Expected the loaded V2 fixture")
      }

      return {
        ...previous,
        authoring: { ...previous.authoring, showNote: next },
      }
    })
  }

  return (
    <section aria-label="Real editor save probe">
      <p data-testid="committed-note">{note ?? "loading"}</p>
      <button type="button" onClick={() => editNote("A")}>
        Commit A
      </button>
      <button
        type="button"
        onClick={() => startTransition(() => editNote("B"))}
      >
        Suspend B transition
      </button>
      <button type="button" onClick={() => editNote("C")}>
        Commit C
      </button>
    </section>
  )
}

function FixturePage() {
  const [mounted, setMounted] = useState(true)

  return (
    <main>
      <button
        type="button"
        onClick={() => {
          releaseB = true
          suspendedB.resolve()
        }}
      >
        Release B
      </button>
      <button type="button" onClick={() => setMounted(false)}>
        Unmount editor
      </button>
      {mounted ? (
        <Suspense fallback={<p data-testid="suspense-fallback">Suspended</p>}>
          <InstalledThemeCatalogProvider
            loadingFallback={<p>Loading the real theme catalog</p>}
          >
            <QuizzEditorProvider initialData={quiz}>
              <StudioEditorProvider>
                <SaveProbe />
              </StudioEditorProvider>
            </QuizzEditorProvider>
          </InstalledThemeCatalogProvider>
        </Suspense>
      ) : (
        <p data-testid="unmounted">Editor unmounted</p>
      )}
    </main>
  )
}

const queryClient = new QueryClient()
const rootRoute = createRootRoute()
const fixtureRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/",
  component: FixturePage,
})
const router = createRouter({
  routeTree: rootRoute.addChildren([fixtureRoute]),
  history: createMemoryHistory({ initialEntries: ["/"] }),
})
const root = document.getElementById("root")

if (!root) {
  throw new Error("Autosave fixture root is missing")
}

createRoot(root).render(
  <QueryClientProvider client={queryClient}>
    <RouterProvider router={router} />
  </QueryClientProvider>,
)
