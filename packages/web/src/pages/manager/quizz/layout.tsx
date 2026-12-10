import { SESSION_ROLES } from "@razzia/common/constants"
import { ensureSession } from "@razzia/web/lib/session"
import { createFileRoute, Outlet, redirect } from "@tanstack/react-router"

export const Route = createFileRoute("/manager/quizz")({
  beforeLoad: async () => {
    if ((await ensureSession()).role !== SESSION_ROLES.MANAGER) {
      // oxlint-disable-next-line typescript/only-throw-error
      throw redirect({ to: "/manager" })
    }
  },
  component: RouteComponent,
})

function RouteComponent() {
  return <Outlet />
}
