import { Button } from "@razzia/extensions/platform-ui"
import {
  BookOpen,
  Download,
  FileSpreadsheet,
  Layers,
  Upload,
} from "lucide-react"
import { useState, type DragEvent } from "react"
import { useTranslation } from "react-i18next"
import type { WorkbookDownloadKind } from "./use-show-file-actions"
import importStyles from "./show-import.css?inline"

interface Props {
  onChooseFile: () => void
  onFile: (file: File) => void
  onDownload: (kind: WorkbookDownloadKind) => void
  checking: boolean
}

const sheets = [
  "Show",
  "Timeline",
  "Questions",
  "Answers",
  "Settings",
  "Help",
] as const
const columns = ["Question", "Answer 1…5", "Correct", "Timer", "Type"] as const

export function ShowImportPanel({
  onChooseFile,
  onFile,
  onDownload,
  checking,
}: Props) {
  const { t, i18n } = useTranslation()
  const [dragging, setDragging] = useState(false)
  const [guide, setGuide] = useState<"simple" | "advanced">("simple")
  const text = (key: string) => t(`extensions:showImport.${key}`)
  const drop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault()
    setDragging(false)
    const file = event.dataTransfer.files.item(0)

    if (file && !checking) {
      onFile(file)
    }
  }

  return (
    <section
      className="studio-import"
      dir={i18n.dir()}
      aria-label={text("panelLabel")}
    >
      <style data-studio-import-styles>{importStyles}</style>
      <div
        className={
          dragging ? "studio-import-drop is-dragging" : "studio-import-drop"
        }
        onDragOver={(event) => {
          event.preventDefault()
          setDragging(true)
        }}
        onDragLeave={(event) => {
          if (!(
            event.relatedTarget instanceof Node &&
            event.currentTarget.contains(event.relatedTarget)
          )) {
            setDragging(false)
          }
        }}
        onDrop={drop}
        aria-busy={checking}
        data-testid="show-import-dropzone"
      >
        <span className="studio-import-icon">
          <Upload size={26} aria-hidden="true" />
        </span>
        <h2>{text("dropTitle")}</h2>
        <p>{text("dropFormats")}</p>
        <Button
          type="button"
          variant="primary"
          onClick={onChooseFile}
          disabled={checking}
          data-testid="choose-show-file"
        >
          {checking ? text("checkingFile") : text("chooseFile")}
        </Button>
        <p className="studio-import-caption" role="status">
          {text("reviewBeforeImport")}
        </p>
      </div>

      <div className="studio-import-templates">
        <article className="studio-import-template">
          <FileSpreadsheet size={24} aria-hidden="true" />
          <h3>{text("simpleTemplate")}</h3>
          <p>{text("simpleDescription")}</p>
          <div className="studio-import-downloads">
            <Button
              type="button"
              variant="secondary"
              onClick={() => onDownload("simple")}
              data-testid="download-simple-template"
            >
              <Download size={16} aria-hidden="true" />
              {text("blankTemplate")}
            </Button>
            <Button
              type="button"
              variant="ghost"
              onClick={() => onDownload("simple-example")}
              data-testid="download-simple-example"
            >
              {text("filledExample")}
            </Button>
          </div>
        </article>
        <article className="studio-import-template">
          <Layers size={24} aria-hidden="true" />
          <h3>{text("advancedTemplate")}</h3>
          <p>{text("advancedDescription")}</p>
          <div className="studio-import-downloads">
            <Button
              type="button"
              variant="secondary"
              onClick={() => onDownload("advanced")}
              data-testid="download-advanced-template"
            >
              <Download size={16} aria-hidden="true" />
              {text("blankTemplate")}
            </Button>
            <Button
              type="button"
              variant="ghost"
              onClick={() => onDownload("advanced-example")}
              data-testid="download-advanced-example"
            >
              {text("fullExample")}
            </Button>
          </div>
        </article>
      </div>

      <details
        className="studio-import-guide"
        data-testid="excel-preparation-guide"
      >
        <summary>
          <BookOpen size={20} aria-hidden="true" />
          <span>{text("prepareTitle")}</span>
        </summary>
        <div className="studio-import-guide-body">
          <div
            className="studio-import-guide-switch"
            aria-label={text("guideFormat")}
          >
            <Button
              type="button"
              variant={guide === "simple" ? "primary" : "ghost"}
              aria-pressed={guide === "simple"}
              onClick={() => setGuide("simple")}
            >
              {text("simpleTemplate")}
            </Button>
            <Button
              type="button"
              variant={guide === "advanced" ? "primary" : "ghost"}
              aria-pressed={guide === "advanced"}
              onClick={() => setGuide("advanced")}
            >
              {text("advancedTemplate")}
            </Button>
          </div>
          {guide === "simple" ? (
            <div data-testid="simple-excel-guide">
              <p>{text("simpleSteps")}</p>
              <dl className="studio-import-fields">
                {columns.map((column, index) => (
                  <div key={column}>
                    <dt>
                      <bdi dir="ltr">{column}</bdi>
                    </dt>
                    <dd>{text(`column${index}`)}</dd>
                  </div>
                ))}
              </dl>
              <p className="studio-import-note">{text("simpleScope")}</p>
            </div>
          ) : (
            <div data-testid="advanced-excel-guide">
              <p>{text("advancedSteps")}</p>
              <dl className="studio-import-fields">
                {sheets.map((sheet) => (
                  <div key={sheet}>
                    <dt>
                      <bdi dir="ltr">{sheet}</bdi>
                    </dt>
                    <dd>{text(`sheet${sheet}`)}</dd>
                  </div>
                ))}
              </dl>
              <p className="studio-import-note">{text("advancedLinking")}</p>
              <p>{text("advancedTime")}</p>
              <p>{text("advancedMedia")}</p>
            </div>
          )}
          <ul className="studio-import-rules">
            <li>{text("fileRules")}</li>
            <li>{text("valuesRules")}</li>
            <li>{text("headerRules")}</li>
          </ul>
        </div>
      </details>
    </section>
  )
}
