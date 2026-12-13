import { useCallback, useEffect, useRef, useState } from "react"
import { useTranslation } from "react-i18next"
import { PackageManager } from "@razzia/web/features/manager/components/packages/PackageManager"
import { useSiteText } from "../../locales"
import { packageStyle } from "../../themes/packages"
import { SiteButton } from "../shared/SiteButton"
import { Cover, catalogueCountLabel } from "../marketing/Catalogue"
import { staffPartyTemplate } from "../marketing/staff-party-template"
import { staffTemplateCopy } from "../marketing/staff-party-template-copy"
import styles from "../marketing/staff-party-template.css?inline"

export function StaffPartyTemplateEntry({
  refresh,
}: {
  refresh: () => Promise<unknown>
}) {
  const t = useSiteText()
  const { i18n } = useTranslation()
  const copy = staffTemplateCopy(i18n.resolvedLanguage ?? i18n.language)
  const [file, setFile] = useState<File | null>(null)
  const [loading, setLoading] = useState(false)
  const [opened, setOpened] = useState(false)
  const [failed, setFailed] = useState(false)
  const request = useRef<AbortController | null>(null)
  const importer = useRef<HTMLDivElement>(null)
  const consumeFile = useCallback(() => setFile(null), [])

  useEffect(() => () => request.current?.abort(), [])
  useEffect(() => {
    if (opened && file) {
      importer.current?.focus()
    }
  }, [opened, file])

  const loadTemplate = async () => {
    if (request.current || file) {
      return
    }

    const controller = new AbortController()
    request.current = controller
    setLoading(true)
    setFailed(false)

    try {
      const response = await fetch(staffPartyTemplate.archiveUrl, {
        cache: "no-store",
        signal: AbortSignal.any([
          controller.signal,
          AbortSignal.timeout(10_000),
        ]),
      })

      if (!response.ok) {
        throw new Error("STAFF_TEMPLATE_UNAVAILABLE")
      }

      const bytes = await response.arrayBuffer()
      controller.signal.throwIfAborted()

      if (!bytes.byteLength || bytes.byteLength > 5_000_000) {
        throw new Error("STAFF_TEMPLATE_INVALID")
      }

      setFile(
        new File([bytes], "staff-party-template.tadazz", {
          type: "application/octet-stream",
        }),
      )
      setOpened(true)
    } catch {
      if (!controller.signal.aborted) {
        setFailed(true)
      }
    } finally {
      if (!controller.signal.aborted) {
        setLoading(false)
      }

      if (request.current === controller) {
        request.current = null
      }
    }
  }

  const idleLabel = opened ? copy.reviewAgain : copy.load
  const loadLabel = loading || file !== null ? copy.loading : idleLabel

  return (
    <section
      className="staff-template-entry"
      data-testid="staff-template-entry"
      dir={i18n.dir()}
    >
      <style>
        {styles}
        {packageStyle}
      </style>
      <div className="staff-template-entry-heading">
        <Cover game={staffPartyTemplate} />
        <div className="staff-template-entry-copy">
          <p className="staff-template-badge">{copy.badge}</p>
          <h1>{copy.heading}</h1>
          <p>
            <strong dir="auto">{t(staffPartyTemplate.title)}</strong> ·{" "}
            {catalogueCountLabel(staffPartyTemplate)}
          </p>
          <p>{copy.summary}</p>
          <ul>
            <li>{copy.details}</li>
            <li>{copy.media}</li>
          </ul>
          <p>{copy.guidance}</p>
          <SiteButton
            className="btn primary"
            disabled={loading || file !== null}
            aria-busy={loading || file !== null}
            onClick={() => void loadTemplate()}
            data-testid="staff-template-load"
          >
            {loadLabel}
          </SiteButton>
          {failed && <p role="alert">{copy.failed}</p>}
          {opened && <p role="status">{copy.nativeFlow}</p>}
        </div>
      </div>
      {opened && (
        <div
          className="site-package-tools"
          ref={importer}
          tabIndex={-1}
          role="region"
          aria-label={copy.nativeFlow}
        >
          <p className="staff-template-details">{copy.keepTheme}</p>
          <PackageManager
            file={file}
            onFileConsumed={consumeFile}
            onImported={refresh}
            fullPage
          />
        </div>
      )}
    </section>
  )
}
