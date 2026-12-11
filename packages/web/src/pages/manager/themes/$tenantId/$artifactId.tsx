/* oxlint-disable typescript/only-throw-error -- TanStack Router redirects are intentionally thrown by beforeLoad. */
import { SESSION_ROLES } from "@razzia/common/constants"
import { ThemeInstallationPreview } from "@razzia/web/features/manager/components/ThemeInstallationPreview"
import { ensureSession } from "@razzia/web/lib/session"
import { createFileRoute, redirect } from "@tanstack/react-router"

export const Route = createFileRoute("/manager/themes/$tenantId/$artifactId")({
  beforeLoad: async () => {
    if ((await ensureSession()).role !== SESSION_ROLES.MANAGER) {
      throw redirect({ to: "/manager" })
    }
  },
  component: () => <ThemeInstallationPreview {...Route.useParams()} />,
})
