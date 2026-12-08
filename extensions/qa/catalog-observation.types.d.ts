import type { createDefaultQuizExtrasV2 } from "../src/core"
import type { normalizeApplicationPreviewDraft } from "../src/core/show-library/application-preview-input"
import type { ResolvedShowTheme } from "../src/core/show-themes/resolve"
import type { ShowThemeSelection } from "../src/core/show-themes/selection"

interface AudioProgressObservation {
  event: string
  url: string
  time: number
  loop: boolean
  duration: number
  volume: number
}

interface PickerObservation {
  observed: HTMLAudioElement[]
  plays: Array<{ url: string; at: number } | { url: string; loop: boolean }>
  progress?: AudioProgressObservation[]
  associations: unknown[]
  selected: unknown
  extras?: ReturnType<typeof createDefaultQuizExtrasV2>
  close?: () => void
  unmount?: () => void
}

interface CatalogObservation extends PickerObservation {
  progress: AudioProgressObservation[]
  selection?: ShowThemeSelection
  theme?: ResolvedShowTheme
  normalized?:
    ReturnType<typeof normalizeApplicationPreviewDraft> | { error: string }
}

declare global {
  interface Window {
    __pickerQA: PickerObservation
    __catalogQA: CatalogObservation
  }
}
