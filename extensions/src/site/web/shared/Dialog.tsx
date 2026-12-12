import { Dialog } from "@razzia/extensions/platform-ui"
import { useEffect, useRef, type ReactNode } from "react"
import { useSiteText } from "../../locales"
import { registerNativeModalLayer } from "../../components/native-modal-layer"

export function SiteDialog({
  title,
  children,
  onClose,
}: {
  title: string
  children: ReactNode
  onClose: () => void
}) {
  const t = useSiteText()

  return (
    <Dialog
      className="site-dialog"
      title={title}
      closeLabel={t("Close")}
      onClose={onClose}
    >
      {children}
    </Dialog>
  )
}

export function ResultDialog({
  label,
  children,
  onClose,
}: {
  label: string
  children: ReactNode
  onClose: () => void
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const modalHost = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const dialog = ref.current
    dialog?.showModal()
    const release =
      dialog && modalHost.current
        ? registerNativeModalLayer(dialog, modalHost.current)
        : undefined

    return () => {
      release?.()
      dialog?.close()
    }
  }, [])

  return (
    <dialog
      className="site-result-dialog"
      ref={ref}
      aria-label={label}
      onCancel={(event) => {
        event.preventDefault()
        onClose()
      }}
    >
      {children}
      <div
        ref={modalHost}
        data-native-modal-portal-host=""
        style={{ display: "contents" }}
      />
    </dialog>
  )
}
