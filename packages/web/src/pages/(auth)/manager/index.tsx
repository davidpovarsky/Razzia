import { ManagerAuthPage } from "@razzia/web/features/manager/components/ManagerAuthPage"
import { managerAuthBeforeLoad } from "@razzia/web/features/manager/account-route-guard"
import { createFileRoute } from "@tanstack/react-router"

export const Route = createFileRoute("/(auth)/manager/")({
  beforeLoad: managerAuthBeforeLoad,
  component: ManagerAuthPage,
  // The public login form stays usable while cookie/session restoration waits.
  // Protected routes still run their own session and authorization guards.
  pendingComponent: ManagerAuthPage,
  pendingMs: 0,
  pendingMinMs: 0,
})
