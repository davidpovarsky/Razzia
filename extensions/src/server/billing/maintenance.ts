import type { BillingService } from "./service"

export function startBillingMaintenance(
  service: BillingService,
  canRun: () => boolean = () => true,
) {
  let stopped = false,
    running = false,
    cursor = ""
  const inbox = setInterval(() => {
    if (stopped || !canRun()) {
      return
    }

    try {
      service.inbox.drain()
      service.creem?.drain()
      void service.stripe
        ?.drain()
        .catch(() => console.error("Stripe billing inbox retry failed"))
    } catch {
      console.error("Billing inbox retry failed")
    }
  }, 10000)
  inbox.unref()
  // Bounded round-robin reconciliation. No provider requests in the game loop.
  const reconcile = setInterval(() => {
    if (
      stopped ||
      !canRun() ||
      running ||
      (!service.config.apiKey && !service.config.stripe?.apiKey)
    ) {
      return
    }

    const row = service.database.sql
      .prepare(
        `SELECT tenant_id FROM (SELECT tenant_id FROM billing_customers UNION SELECT tenant_id FROM billing_intents)
      WHERE tenant_id>? ORDER BY tenant_id LIMIT 1`,
      )
      .get(cursor) as { tenant_id: string } | undefined

    if (!row) {
      cursor = ""

      return
    }

    cursor = row.tenant_id
    running = true
    void service
      .reconcile(row.tenant_id)
      .catch(() => console.error("Billing reconciliation failed"))
      .finally(() => {
        running = false
      })
  }, 60000)
  reconcile.unref()

  return () => {
    stopped = true
    clearInterval(inbox)
    clearInterval(reconcile)
  }
}
