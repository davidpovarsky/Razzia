import { createContext, useContext, type ReactNode } from "react"

export interface StudioElementRect {
  /** Coordinates in the parent browser viewport, after the iframe transform. */
  x: number
  y: number
  width: number
  height: number
}

export type StudioElementAction =
  "select" | "edit" | "menu" | "hover" | "leave" | "measure"

export interface StudioElementSelection {
  editing: boolean
  onSelectElement: (
    elementId: string,
    rect?: StudioElementRect | null,
    action?: StudioElementAction,
  ) => void
}

const StudioElementSelectionContext =
  createContext<StudioElementSelection | null>(null)

/** Only the authoring canvas supplies this port. Playback and live rooms have none. */
export function StudioElementSelectionProvider({
  value,
  children,
}: {
  value: StudioElementSelection
  children: ReactNode
}) {
  return (
    <StudioElementSelectionContext.Provider value={value}>
      {children}
    </StudioElementSelectionContext.Provider>
  )
}

export function useStudioElementSelection() {
  return useContext(StudioElementSelectionContext)
}
