import { createContext, useContext, useState, type ReactNode } from "react"
import { createPortal } from "react-dom"
import { EditorWorkspace } from "@razzia/extensions/presentation"
import { List, Pencil } from "lucide-react"
import { useTranslation } from "react-i18next"
import QuizzEditorSidebar from "../QuizzEditorSidebar"
import { useStudioEditor } from "./studio-editor-context"

const InspectorTarget = createContext<HTMLDivElement | null>(null)

/** The timeline and both panel shells belong to Studio, not to a selected card. */
export function StudioPersistentWorkspace({
  children,
}: {
  children?: ReactNode
}) {
  const { t } = useTranslation()
  const { inspectorRequest } = useStudioEditor()
  const [target, setTarget] = useState<HTMLDivElement | null>(null)

  return (
    <InspectorTarget.Provider value={target}>
      <EditorWorkspace
        className="native-editor-workspace"
        ariaLabel={t("extensions:studio.tabs.questions", "Questions")}
        closeLabel={t("common:close", "Close")}
        panelRequest={inspectorRequest}
        panels={[
          {
            id: "timeline",
            label: t("extensions:studio.tabs.questions", "Questions"),
            icon: <List size={19} />,
            side: "left",
            dock: true,
            content: <QuizzEditorSidebar />,
          },
          {
            id: "edit",
            label: t("common:edit", "Edit"),
            icon: <Pencil size={19} />,
            side: "right",
            dock: true,
            content: null,
            contentRef: setTarget,
          },
        ]}
      >
        {children}
      </EditorWorkspace>
    </InspectorTarget.Provider>
  )
}

/** Only the selected card's fields and canvas change. React events still bubble
 * through EditorWorkspace, including keyboard handling for compact drawers. */
export function StudioWorkspaceContent({
  inspector,
  children,
}: {
  inspector: ReactNode
  children: ReactNode
}) {
  const target = useContext(InspectorTarget)

  return (
    <>
      {target && createPortal(inspector, target)}
      {children}
    </>
  )
}
