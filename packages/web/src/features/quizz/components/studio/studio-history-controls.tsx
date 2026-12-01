import Button from "@razzia/web/components/Button"
import { Redo2, Undo2 } from "lucide-react"
import { useEffect } from "react"
import { DropdownMenu } from "radix-ui"
import { useTranslation } from "react-i18next"
import { useStudioEditor } from "./studio-editor-context"

export function useStudioHistoryShortcuts(disabled: boolean) {
  const { canUndo, canRedo, undo, redo } = useStudioEditor()
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (
        disabled ||
        event.defaultPrevented ||
        event.altKey ||
        !(event.ctrlKey || event.metaKey)
      ) {
        return
      }

      const { target } = event

      if (
        target instanceof HTMLElement &&
        target.closest(
          "input, textarea, select, [contenteditable='true'], [role='textbox']",
        )
      ) {
        return
      }

      const key = event.key.toLowerCase()
      const wantsUndo = key === "z" && !event.shiftKey
      const wantsRedo = (key === "z" && event.shiftKey) || key === "y"

      if (wantsUndo && canUndo) {
        event.preventDefault()
        undo()
      } else if (wantsRedo && canRedo) {
        event.preventDefault()
        redo()
      }
    }
    window.addEventListener("keydown", onKeyDown)

    return () => window.removeEventListener("keydown", onKeyDown)
  }, [disabled, canUndo, canRedo, undo, redo])
}

export function StudioHistoryControls({
  disabled,
  menu = false,
}: {
  disabled: boolean
  menu?: boolean
}) {
  const { canUndo, canRedo, undo, redo } = useStudioEditor()
  const { t } = useTranslation()
  const actions = [
    {
      id: "undo",
      label: t("extensions:editor.undo"),
      icon: Undo2,
      enabled: canUndo,
      run: undo,
    },
    {
      id: "redo",
      label: t("extensions:editor.redo"),
      icon: Redo2,
      enabled: canRedo,
      run: redo,
    },
  ]

  return (
    <div
      className={
        menu ? "flex w-full flex-col gap-1" : "flex shrink-0 items-center gap-1"
      }
    >
      {actions.map(({ id, label, icon: Icon, enabled, run }) => {
        const unavailable = disabled || !enabled
        const button = (
          <Button
            key={id}
            type="button"
            size="sm"
            disabled={unavailable}
            className={
              menu
                ? "ux-editor-secondary w-full justify-start gap-2"
                : "bg-accent text-accent-foreground p-2"
            }
            aria-label={label}
            title={label}
            onClick={menu ? undefined : run}
            data-testid={`studio-${id}`}
          >
            <Icon className="size-4 rtl:-scale-x-100" aria-hidden="true" />
            {menu && <span>{label}</span>}
          </Button>
        )

        return menu ? (
          <DropdownMenu.Item
            key={id}
            asChild
            disabled={unavailable}
            onSelect={run}
          >
            {button}
          </DropdownMenu.Item>
        ) : (
          button
        )
      })}
    </div>
  )
}
