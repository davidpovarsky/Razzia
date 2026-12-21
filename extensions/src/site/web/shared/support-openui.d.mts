import type { ComponentType, HTMLAttributes, ReactNode } from "react"

export interface AssistantTarget {
  id: string
  title: string
}

export interface AssistantMessageProps {
  response?: string | null
  isStreaming?: boolean
  targets?: AssistantTarget[]
  facts?: Record<
    string,
    { label: string; displayValue: string; status?: string }
  >
  openTarget?: (id: string) => void
  sendFollowup?: (text: string) => void
  primitives?: {
    Card: ComponentType<HTMLAttributes<HTMLElement>>
    Button: ComponentType<
      import("react").ButtonHTMLAttributes<HTMLButtonElement>
    >
    Badge: ComponentType<HTMLAttributes<HTMLSpanElement>>
    Table: ComponentType<{ children?: ReactNode }>
  }
  locale?: "he" | "en"
  fallbackText?: string
}

export declare const TadazzAssistantMessage: ComponentType<AssistantMessageProps>

export declare const AssistantProgress: ComponentType<{
  events?: Array<{ kind: string; label: string }>
}>

export declare const library: { prompt(): string }
