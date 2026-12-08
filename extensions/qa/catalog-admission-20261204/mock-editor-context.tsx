import { createContext, useContext, useState } from "react"
import {
  createDefaultQuizExtrasV2,
  showThemeRegistry,
} from "@razzia/extensions/core"
const Context = createContext<any>(null)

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
      .find((item) => item.id === "tadazz-classic")!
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

export const useQuizzEditor = () => useContext(Context)
