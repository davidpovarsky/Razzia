/** Synthetic identities for the existing isolated package browser projects. */
export type PackageFixtureRole = "author" | "reviewer" | "stranger"

export function packageFixtureEmail(
  project: string | undefined,
  role: PackageFixtureRole,
): string {
  if (project !== undefined && project !== "chromium" && project !== "webkit") {
    throw new Error("Unsupported isolated package browser project")
  }

  const prefix = project ? `package-${project}` : "package"

  return `${prefix}-${role}@example.invalid`
}
