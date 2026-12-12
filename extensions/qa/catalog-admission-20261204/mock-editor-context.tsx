import {
  createContext,
  useContext,
  useState,
  type Dispatch,
  type SetStateAction,
} from "react"
import type { useQuizzEditor as useApplicationQuizzEditor } from "@razzia/web/features/quizz/contexts/quizz-editor-context"
import {
  createDefaultQuizExtrasV2,
  showThemeRegistry,
} from "@razzia/extensions/core"
type ApplicationEditor = ReturnType<typeof useApplicationQuizzEditor>
type FixtureExtras = ReturnType<typeof createDefaultQuizExtrasV2>
type FixtureEditor = Pick<
  ApplicationEditor,
  "quizzId" | "questions" | "currentIndex" | "updateQuestion"
> & {
  extras: FixtureExtras
  setExtras: Dispatch<SetStateAction<FixtureExtras>>
}
const Context = createContext<FixtureEditor | null>(null)

export function MockEditorProvider({
  children,
}: {
  children: React.ReactNode
}) {
  const [extras, setExtras] = useState(() => {
    const initial = createDefaultQuizExtrasV2(
      "qa-media-show",
      ["00000000-0000-4000-8000-000000000001"],
      "a".repeat(64),
    )
    const theme = showThemeRegistry
      .listLatest()
      .find((item) => item.id === "tadazz-classic")

    if (!theme) {
      throw new Error("Missing tadazz-classic fixture theme")
    }

    initial.defaults.showTheme = {
      id: theme.id,
      version: theme.version,
      overrides: {},
    }
    initial.mediaCatalog = [
      {
        name: "calm.wav",
        url: "/media/calm.wav",
        type: "audio",
        library: {
          category: "music",
          mood: "Calm",
          tags: ["Finale", "Gentle"],
          loop: true,
        },
      },
      {
        name: "strike.wav",
        url: "/media/strike.wav",
        type: "audio",
        library: { category: "sfx", tags: ["Spark"], loop: false },
      },
      {
        name: "background.svg",
        url: "/media/background.svg",
        type: "image",
        library: { category: "background", tags: ["Evening"], mood: "Calm" },
      },
    ]

    return initial
  })
  Object.assign(window.__pickerQA, { extras })

  return (
    <Context.Provider
      value={{
        quizzId: "qa-media-show",
        questions: [],
        currentIndex: 0,
        extras,
        setExtras,
        updateQuestion: (_index: number, question: unknown) => {
          window.__pickerQA.selected = question
        },
      }}
    >
      {children}
    </Context.Provider>
  )
}

export const useQuizzEditor = () => {
  const context = useContext(Context)

  if (!context) {
    throw new Error("useQuizzEditor requires MockEditorProvider")
  }

  return context
}
