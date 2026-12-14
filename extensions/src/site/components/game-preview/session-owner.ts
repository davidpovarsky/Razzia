import {
  sessionMatchesSelection,
  previewUnavailableReasonSchema,
  previewSelectionSchema,
  previewPreferencesSchema,
  type GamePreviewProvider,
  type GamePreviewSession,
  type PreviewSelection,
  type PreviewSnapshot,
  type PreviewUnavailableReason,
  type PreviewPreferences,
} from "./contracts"
import type { createPreviewCoordinator } from "./coordinator"
import { createDeferred } from "./deferred"
import type { PreviewFailureStage } from "../../web/activity/browser-error-metadata"

export type PreviewConsumerState =
  | { status: "inactive" | "loading" }
  | { status: "unavailable"; reason: PreviewUnavailableReason }
  | { status: "ready"; snapshot: PreviewSnapshot }

type Coordinator = ReturnType<typeof createPreviewCoordinator>
type Lease = ReturnType<Coordinator["claim"]>
interface Activation {
  lease: Lease | null
  session: GamePreviewSession | null
  unsubscribe: (() => void) | null
  mounting: Promise<void> | null
  released: boolean
  mounted: boolean
  drained: Promise<void> | null
  failureReported: boolean
}

/** Lazy original-provider lifecycle. No playback clock, stage implementation or data cache. */
export function createPreviewSessionOwner({
  coordinator,
  provider,
  selection,
  preferences,
  onState,
  onFailure,
}: {
  coordinator: Coordinator
  provider?: GamePreviewProvider
  selection: PreviewSelection
  preferences?: Readonly<PreviewPreferences>
  onState: (state: PreviewConsumerState) => void
  onFailure?: (
    stage: PreviewFailureStage,
    error?: unknown,
    reason?: PreviewUnavailableReason,
  ) => void
}) {
  let current: Activation | null = null
  let disposed = false
  const parsedSelection = previewSelectionSchema.safeParse(selection)
  const selected = parsedSelection.success
    ? Object.freeze(parsedSelection.data)
    : null
  const parsedPreferences =
    preferences === undefined
      ? undefined
      : previewPreferencesSchema.safeParse(preferences)
  const emit = (state: PreviewConsumerState) => {
    if (!disposed) {
      onState(state)
    }
  }
  const owns = (activation: Activation) =>
    !disposed &&
    current === activation &&
    activation.lease?.isCurrent() === true
  const usable = (activation: Activation) =>
    owns(activation) && !activation.released

  function release(activation: Activation): Promise<void> {
    if (activation.drained) {
      return activation.drained
    }

    activation.released = true
    activation.mounted = false
    const { unsubscribe, session } = activation
    activation.unsubscribe = null
    activation.session = null
    const settled = createDeferred<undefined>()
    activation.drained = settled.promise
    const cleanup = async () => {
      // Revoke original transitions/audio now, before waiting for an async mount.
      let failed = false

      try {
        unsubscribe?.()
      } catch {
        failed = true
      }

      try {
        await session?.dispose()
      } catch {
        failed = true
      }

      await activation.mounting?.catch(() => undefined)

      if (failed) {
        throw new Error("inline-preview:cleanup-unavailable")
      }
    }
    void cleanup().then(
      () => settled.resolve(undefined),
      (error: unknown) => settled.reject(error),
    )

    return settled.promise
  }

  function reportFailure(
    activation: Activation,
    stage: PreviewFailureStage,
    {
      error,
      reason,
    }: {
      error?: unknown
      reason?: PreviewUnavailableReason
    },
  ) {
    if (!owns(activation) || activation.failureReported) {
      return
    }

    activation.failureReported = true

    try {
      onFailure?.(stage, error, reason)
    } catch {
      // Optional diagnostics must never interfere with the preview.
    }
  }

  async function fail(
    activation: Activation,
    stage: PreviewFailureStage = "interaction",
    error?: unknown,
  ) {
    reportFailure(activation, stage, {
      error,
      reason: "playback-unavailable",
    })
    await release(activation).catch(() => undefined)

    if (owns(activation)) {
      emit({ status: "unavailable", reason: "playback-unavailable" })
    }
  }

  return {
    async open(element: HTMLElement) {
      if (disposed) {
        return
      }

      const activation: Activation = {
        lease: null,
        session: null,
        unsubscribe: null,
        mounting: null,
        released: false,
        mounted: false,
        drained: null,
        failureReported: false,
      }
      activation.lease = coordinator.claim(() => {
        if (current === activation) {
          current = null
          emit({ status: "inactive" })
        }

        return release(activation)
      })

      if (!activation.lease.isCurrent()) {
        return
      }

      current = activation
      emit({ status: "loading" })

      if (!(await activation.lease.ready())) {
        if (owns(activation)) {
          reportFailure(activation, "cleanup", {
            error: undefined,
            reason: "playback-unavailable",
          })
          emit({ status: "unavailable", reason: "playback-unavailable" })
        }

        return
      }

      if (!provider || !selected || parsedPreferences?.success === false) {
        emit({ status: "unavailable", reason: "source-unavailable" })

        return
      }

      let stage: PreviewFailureStage = "open"

      try {
        const result = parsedPreferences?.success
          ? await provider.open(
              selected,
              activation.lease.signal,
              Object.freeze(parsedPreferences.data),
            )
          : await provider.open(selected, activation.lease.signal)

        if (!usable(activation)) {
          // Open is projection-only. A late result never gets a stage mount.
          if (result.status === "ready") {
            await result.session.dispose()
          }

          return
        }

        if (result.status === "unavailable") {
          const reason = previewUnavailableReasonSchema.safeParse(result.reason)

          if (
            reason.success &&
            (reason.data === "renderer-unavailable" ||
              reason.data === "assets-unavailable" ||
              reason.data === "playback-unavailable" ||
              reason.data === "stale-revision")
          ) {
            reportFailure(activation, "admission", {
              error: undefined,
              reason: reason.data,
            })
          }

          emit({
            status: "unavailable",
            reason: reason.success ? reason.data : "source-unavailable",
          })

          return
        }

        activation.session = result.session

        if (!sessionMatchesSelection(result.session, selected)) {
          reportFailure(activation, "admission", {
            error: undefined,
            reason: "renderer-unavailable",
          })
          await release(activation)

          if (owns(activation)) {
            emit({ status: "unavailable", reason: "renderer-unavailable" })
          }

          return
        }

        const { session } = result
        stage = "mount"
        activation.mounting = Promise.resolve().then(async () => {
          if (usable(activation)) {
            await session.mount(element, { muted: true })
          }
        })
        await activation.mounting

        if (!usable(activation)) {
          return
        }

        activation.mounted = true
        stage = "snapshot"
        const publish = () => {
          if (!usable(activation)) {
            return
          }

          try {
            emit({ status: "ready", snapshot: session.snapshot() })
          } catch (error) {
            void fail(activation, "snapshot", error)
          }
        }
        const unsubscribe = session.subscribe(publish)

        if (!usable(activation)) {
          unsubscribe()
        } else {
          activation.unsubscribe = unsubscribe
        }

        publish()
      } catch (error) {
        // Do not forward provider errors, tokens, private titles or paths to DOM.
        await fail(activation, stage, error)
      }
    },
    session() {
      return current?.mounted && owns(current) && !current.released
        ? current.session
        : null
    },
    close() {
      current?.lease?.release()
    },
    fail(stage: PreviewFailureStage = "interaction", error?: unknown) {
      if (current && owns(current)) {
        return fail(current, stage, error)
      }

      return Promise.resolve()
    },
    dispose() {
      disposed = true
      current?.lease?.release()
    },
  }
}
