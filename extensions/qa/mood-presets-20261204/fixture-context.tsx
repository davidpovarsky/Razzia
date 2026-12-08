import { createContext, useContext } from "react"

// Explicitly synthetic authoring state; no account or game transport is created.
export const FixtureEditor = createContext<any>(null)

export const useQuizzEditor = () => useContext(FixtureEditor)
