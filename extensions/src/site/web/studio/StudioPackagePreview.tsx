import { useParams } from "@tanstack/react-router"
import { useTranslation } from "react-i18next"
import { PackageManager } from "@razzia/web/features/manager/components/packages/PackageManager"
import { PackageSaveConsent } from "@razzia/web/features/manager/components/packages/PackageSaveConsent"
import { SiteLink } from "../shared/SiteLink"
import { ReferenceCanvas } from "../shared/ReferenceCanvas"
import studio from "../../../../site-assets/studio.css?inline"
import { corrections } from "../../themes/corrections"
import { studioStyle } from "../../themes/studio"
import { sitePlatformStyle } from "../../themes/platform"
import { packageStyle } from "../../themes/packages"

function readRouteString(params: unknown, key: string): string | undefined {
  if (typeof params !== "object" || params === null || Array.isArray(params)) {
    return undefined
  }

  const value: unknown = Reflect.get(params, key)

  return typeof value === "string" ? value : undefined
}

function PackagePage({ children }: { children: import("react").ReactNode }) {
  const { t } = useTranslation()

  return (
    <ReferenceCanvas variant="studio" styles={studio}>
      <style>
        {corrections}
        {studioStyle}
        {sitePlatformStyle}
        {packageStyle}
      </style>
      <div
        className="site-package-consent-page"
        style={{
          width: "100%",
          maxWidth: 960,
          marginInline: "auto",
          padding: "clamp(16px, 4vw, 32px)",
        }}
      >
        <header
          style={{
            display: "flex",
            flexWrap: "wrap",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 16,
            marginBottom: 24,
          }}
        >
          <SiteLink href="/studio/games" aria-label="Tadazz">
            <img
              src="/tadazz-design-reference/marketing-logo.webp"
              alt="Tadazz"
              style={{ display: "block", width: 120, maxWidth: "100%" }}
            />
          </SiteLink>
          <SiteLink className="btn ghost" href="/studio/games">
            {t("tadazzSite:Back")}
          </SiteLink>
        </header>
        {children}
      </div>
    </ReferenceCanvas>
  )
}

export function StudioPackagePreview() {
  const { t } = useTranslation()
  const params: unknown = useParams({ strict: false })
  const uploadId = readRouteString(params, "uploadId")
  const revisionText = readRouteString(params, "revision")
  const gameId = readRouteString(params, "gameId")
  const revision = Number(revisionText)
  const valid =
    uploadId &&
    /^[A-Za-z0-9_-]{1,160}$/u.test(uploadId) &&
    gameId &&
    /^[A-Za-z0-9._-]{1,160}$/u.test(gameId) &&
    Number.isSafeInteger(revision) &&
    revision > 0

  return (
    <ReferenceCanvas variant="studio" styles={studio}>
      <style>
        {corrections}
        {studioStyle}
        {sitePlatformStyle}
        {packageStyle}
      </style>
      <main
        className="site-package-preview-page"
        style={{
          width: "100%",
          maxWidth: 760,
          marginInline: "auto",
          padding: "clamp(16px, 4vw, 32px)",
        }}
      >
        <header
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            marginBottom: 24,
          }}
        >
          <SiteLink href="/studio/games" aria-label="Tadazz">
            <img
              src="/tadazz-design-reference/marketing-logo.webp"
              alt="Tadazz"
              style={{ width: 120, maxWidth: "100%" }}
            />
          </SiteLink>
          <SiteLink className="btn ghost" href="/studio/games">
            {t("tadazzSite:Back")}
          </SiteLink>
        </header>
        <div>
          {valid ? (
            <PackageManager
              key={`${uploadId}:${revision}:${gameId}`}
              file={null}
              onImported={() => undefined}
              onFileConsumed={() => undefined}
              initialUploadId={uploadId}
              initialExpectedRevision={revision}
              initialGameId={gameId}
              fullPage
            />
          ) : (
            <p role="alert">{t("extensions:packages.runtimeFailed")}</p>
          )}
        </div>
      </main>
    </ReferenceCanvas>
  )
}

export function StudioPackageSaveConsent() {
  const params: unknown = useParams({ strict: false })
  const requestId = readRouteString(params, "requestId")
  const { t } = useTranslation()

  return (
    <PackagePage>
      {requestId && /^[A-Za-z0-9_-]{1,160}$/u.test(requestId) ? (
        <PackageSaveConsent requestId={requestId} />
      ) : (
        <p role="alert">{t("extensions:packages.runtimeFailed")}</p>
      )}
    </PackagePage>
  )
}
