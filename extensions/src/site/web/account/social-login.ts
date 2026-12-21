export type SocialProvider = "google" | "apple"

/** Device affects prominence only, never which configured method is permitted. */
export function orderedSocialProviders(
  value: unknown,
  userAgent: string,
): SocialProvider[] {
  if (!Array.isArray(value)) {
    return []
  }

  const first = /Macintosh|MacIntel|iPhone|iPad|iPod/iu.test(userAgent)
    ? "apple"
    : "google"

  return (
    [first, first === "apple" ? "google" : "apple"] as SocialProvider[]
  ).filter((provider) => value.includes(provider))
}

export interface SocialLoginResult {
  status: "authenticated" | "link_required"
  token?: string
  email?: string
  provider?: SocialProvider
  returnTo: string
}

export async function socialLoginRequest<T>(
  action: string,
  fields: Record<string, string> = {},
): Promise<T> {
  const response = await fetch(`/api/auth/${action}`, {
    method: "POST",
    credentials: "same-origin",
    cache: "no-store",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(fields),
  })
  const body = (await response.json().catch(() => ({}))) as { error?: string }

  if (!response.ok) {
    throw new Error(body.error ?? "social-login-failed")
  }

  return body as T
}
