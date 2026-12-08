import { expect, type APIRequestContext } from "@playwright/test"
import {
  packageFixtureEmail,
  type PackageFixtureRole,
} from "../../../scripts/qa/package-fixture-accounts"

/** Real account login, with each original browser project owning its fixture. */
export async function loginPackageAccount(
  request: APIRequestContext,
  project: string,
  role: PackageFixtureRole = "author",
) {
  const response = await request.post(
    "http://127.0.0.1:3190/api/accounts/login",
    {
      data: {
        email: packageFixtureEmail(project, role),
        password: "Package-QA-only-password-2026",
      },
    },
  )
  expect(response.ok(), await response.text()).toBe(true)

  return response.json() as Promise<{ token: string; clientId: string }>
}
