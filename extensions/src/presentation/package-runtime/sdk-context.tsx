import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useState,
  type PropsWithChildren,
} from "react"
import type { RuntimeSnapshot } from "../../core/packages/protocol"

export interface ThemeSDK {
  snapshot: RuntimeSnapshot
  asset: (id: string) => string
  submitAnswer: (optionIds: string[]) => void
  submitEstimation: (value: number) => void
  requestAudioCue: (cueId: string) => void
  openJoinLink: () => void
  resolveStoryTie: (candidateIndex: number) => void
}

export interface ThemeMediaRect {
  x: number
  y: number
  width: number
  height: number
}

export type ThemeElementAction =
  "select" | "edit" | "menu" | "hover" | "leave" | "measure"

export interface ThemeRuntime extends ThemeSDK {
  selectElement: (
    elementId: string,
    rect?: ThemeMediaRect | null,
    action?: ThemeElementAction,
  ) => void
  reportMediaLayout: (mediaKey: string, rect: ThemeMediaRect | null) => void
}

interface AnswerSelection {
  selected: readonly string[]
  canSubmit: boolean
  toggle: (id: string) => void
  clear: () => void
  submit: () => void
}

const RuntimeContext = createContext<ThemeRuntime | null>(null)
const SelectionContext = createContext<AnswerSelection | null>(null)

export function useThemeSDK(): ThemeSDK {
  const runtime = useContext(RuntimeContext)

  if (!runtime) {
    throw new Error("Theme SDK is available inside mount()")
  }

  return runtime
}

export function useThemeRuntime(): ThemeRuntime {
  const runtime = useContext(RuntimeContext)

  if (!runtime) {
    throw new Error("Theme SDK is available inside mount()")
  }

  return runtime
}

export function useThemeSnapshot(): RuntimeSnapshot {
  return useThemeSDK().snapshot
}

/** Shared local selection only; the host remains the authority for accepting votes. */
export function useAnswerSelection(): AnswerSelection {
  const selection = useContext(SelectionContext)

  if (!selection) {
    throw new Error("Answer selection is available inside mount()")
  }

  return selection
}

export function ThemeSDKProvider({
  runtime,
  children,
}: PropsWithChildren<{ runtime: ThemeRuntime }>) {
  const { snapshot } = runtime
  const key =
    snapshot.presentation?.answerEntranceKey ??
    `${snapshot.roomId}:${snapshot.questionId}`
  const [choice, setChoice] = useState<{ key: string; ids: string[] }>({
    key,
    ids: [],
  })
  const selected = useMemo(
    () =>
      choice.key === key
        ? choice.ids.filter((id) =>
            snapshot.answers.some((answer) => answer.id === id),
          )
        : [],
    [choice, key, snapshot.answers],
  )
  const canAnswer =
    snapshot.role === "player" &&
    snapshot.phase === "voting" &&
    snapshot.canAnswer &&
    !snapshot.paused &&
    snapshot.questionType !== "estimation"
  const toggle = useCallback(
    (id: string) => {
      if (!canAnswer || !snapshot.answers.some((answer) => answer.id === id)) {
        return
      }

      setChoice((current) => {
        const ids = current.key === key ? current.ids : []
        const toggled = ids.includes(id)
          ? ids.filter((value) => value !== id)
          : [...ids, id]
        const next = snapshot.questionType === "multi" ? toggled : [id]

        return { key, ids: next }
      })
    },
    [canAnswer, key, snapshot.answers, snapshot.questionType],
  )
  const clear = useCallback(() => setChoice({ key, ids: [] }), [key])
  const canSubmit = canAnswer && selected.length > 0
  const submit = useCallback(() => {
    if (canSubmit) {
      runtime.submitAnswer([...selected])
    }
  }, [canSubmit, runtime.submitAnswer, selected])
  const selection = useMemo(
    () => ({ selected, canSubmit, toggle, clear, submit }),
    [selected, canSubmit, toggle, clear, submit],
  )

  return (
    <RuntimeContext.Provider value={runtime}>
      <SelectionContext.Provider value={selection}>
        {children}
      </SelectionContext.Provider>
    </RuntimeContext.Provider>
  )
}
