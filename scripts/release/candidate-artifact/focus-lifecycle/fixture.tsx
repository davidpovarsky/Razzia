import { useRef, useState } from "react"
import { createRoot } from "react-dom/client"
import { Dialog } from "__SOURCE__/extensions/src/platform-ui/dialog"
import { PlatformScope } from "__SOURCE__/extensions/src/platform-ui/scope"

const mode = new URLSearchParams(location.search).get("mode") ?? ""
const host = mode.startsWith("host-")
const radixTrigger = mode === "host-default" || mode === "host-disconnected"
const conditional = mode !== "native-normal" && !radixTrigger

function App() {
  const launcher = useRef<HTMLButtonElement>(null)
  const alternate = useRef<HTMLButtonElement>(null)
  const detached = useRef<HTMLButtonElement | null>(null)
  const [open, setOpen] = useState(false)
  const [mounted, setMounted] = useState(!conditional)
  const [switched, setSwitched] = useState(false)
  const explicit =
    mode === "host-default"
      ? undefined
      : mode.endsWith("disconnected")
        ? detached
        : mode === "native-normal" || switched
          ? alternate
          : launcher

  const change = (next: boolean) => {
    setOpen(next)
    if (conditional) setMounted(next)
  }
  const openDialog = () => {
    detached.current = document.createElement("button")
    change(true)
  }
  const launcherButton = (
    <button id="launcher" ref={launcher} type="button" onClick={openDialog}>
      Open actual dialog
    </button>
  )

  return (
    <PlatformScope
      context={host ? "platform.host" : "platform.studio"}
      appearance="light"
    >
      <h1>Dialog focus lifecycle</h1>
      {!radixTrigger && launcherButton}
      <button id="alternate" ref={alternate} type="button">
        Alternate return target
      </button>
      <p id="phase">{switched ? "ref switched" : "initial ref"}</p>
      {mounted && (
        <Dialog
          title="Actual platform dialog"
          description="Isolated lifecycle check; no customer or game data."
          closeLabel="Close dialog"
          data-testid="focus-dialog"
          open={open}
          onOpenChange={change}
          returnFocusRef={explicit}
          trigger={radixTrigger ? launcherButton : undefined}
        >
          <input aria-label="Inside dialog" />
          <button
            id="switch-target"
            type="button"
            onClick={() => setSwitched(true)}
          >
            Change explicit return ref
          </button>
          <button
            id="unmount"
            type="button"
            onClick={() => {
              setOpen(false)
              setMounted(false)
            }}
          >
            Unmount now
          </button>
        </Dialog>
      )}
    </PlatformScope>
  )
}
createRoot(document.getElementById("root")!).render(<App />)
