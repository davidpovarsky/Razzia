/**
 * Browsers announce a postponed ResizeObserver measurement as a window "error"
 * without an error object. It is a notice: layout settles on the next frame.
 * Reporting it as a crash made the host drop a healthy theme.
 */
export function isResizeObserverNotice(
  event: Pick<ErrorEvent, "message"> & { error?: unknown },
) {
  return !event.error && /^ResizeObserver loop\b/u.test(event.message)
}
