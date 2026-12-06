/** The four commercial one-time event packages include telephone participation.
 * The legacy numeric phoneMinutes field is retained for provider compatibility;
 * it is not a telephone allowance for these plans.
 */
export function isEventLicence(planId: string): boolean {
  return ["single-20", "single-50", "single-100", "single-250"].includes(planId)
}
