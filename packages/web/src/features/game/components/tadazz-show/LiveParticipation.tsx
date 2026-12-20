import { Users } from "lucide-react"
import { useTranslation } from "react-i18next"

/** Public numeric status. This component never receives private roster data. */
export function LiveParticipation({
  connected,
  answered,
  voting,
  inline = false,
  hostRegistered,
  translate,
}: {
  connected: number
  answered: number
  voting: boolean
  inline?: boolean
  hostRegistered?: number
  translate?: ReturnType<typeof useTranslation>["t"]
}) {
  const translation = useTranslation()
  const t = translate ?? translation.t

  return (
    <div
      role="status"
      aria-live="polite"
      aria-atomic="true"
      data-testid="tadazz-live-participation"
      className={
        inline
          ? "flex flex-wrap items-center gap-x-3 gap-y-1"
          : "font-display pointer-events-none absolute bottom-3 left-3 z-40 flex max-w-[calc(100%-24px)] flex-wrap items-center gap-x-4 gap-y-1 rounded-lg bg-black/40 px-3 py-1.5 text-sm font-semibold text-white"
      }
    >
      <span
        className="flex items-center gap-2"
        data-testid="tadazz-live-connected"
        data-count={connected}
      >
        <Users aria-hidden="true" style={{ width: "1em", height: "1em" }} />
        {hostRegistered === undefined ? (
          t("extensions:tadazzShow.participation.connected", {
            count: connected,
          })
        ) : (
          <bdi
            dir="ltr"
            data-testid="host-connected-counter"
          >{`${connected} / ${hostRegistered}`}</bdi>
        )}
      </span>
      {voting && (
        <span data-testid="tadazz-live-answered" data-count={answered}>
          {t("extensions:tadazzShow.participation.answered", {
            answered,
            connected,
          })}
        </span>
      )}
    </div>
  )
}
