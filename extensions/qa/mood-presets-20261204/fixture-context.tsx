import {
  createContext,
  useContext,
  type Dispatch,
  type SetStateAction,
} from "react"
import type { QuizExtrasV2 } from "@razzia/extensions/core"

// Explicitly synthetic authoring state; no account or game transport is created.
export type FixtureExtras = Pick<QuizExtrasV2, "audio" | "perQuestion">

interface FixtureEditorState {
  quizzId: string
  extras: FixtureExtras
  setExtras: Dispatch<SetStateAction<FixtureExtras>>
}

export const FixtureEditor = createContext<FixtureEditorState | null>(null)

export const useQuizzEditor = () => {
  const context = useContext(FixtureEditor)

  if (!context) {
    throw new Error("useQuizzEditor requires FixtureEditor.Provider")
  }

  return context
}
