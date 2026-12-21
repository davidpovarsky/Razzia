export type FixtureShutdownStage =
  | "signals-armed"
  | "handler-enter"
  | "registry-returned"
  | "reconciliation-returned"
  | "activity-returned"
  | "io-close-returned"
  | "server-close-returned"
  | "before-exit"

export function createFixtureShutdownObservation(): {
  mark(stage: FixtureShutdownStage): void
}

export function createDriverShutdownObservation(options: {
  enabled: boolean
  sourceCommit: string
  outputDirectory: string
}): {
  environment: Record<string, string>
  bindChild(pid: number | undefined): void
  disconnectsBegin(socketEntries: number): void
  disconnectsEnd(): void
  signalRequested(signal: "SIGTERM" | "SIGINT"): void
  signalSent(sent: boolean): void
  guardFired(): void
  guardSignalSent(sent: boolean): void
  childExited(code: number | null, signal: string | null): void
  writeAfterExit(
    child:
      | {
          pid?: number
          exitCode: number | null
          signalCode: string | null
        }
      | undefined,
  ): {
    status: "DISABLED" | "INCOMPLETE" | "WRITTEN" | "ERROR"
    diagnosticOnly: true
    path?: string
    errorCode?: string
  }
}
