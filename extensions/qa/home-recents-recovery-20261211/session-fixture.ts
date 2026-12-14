import { SESSION_ROLES } from "@qa/source/packages/common/src/constants"

export const FIXTURE_ACCOUNT_ID = "qa-home-recents-account"

export function fixtureState() {
  return new URLSearchParams(location.search).get("case") || "recent"
}

// This module is an exact test-entry alias only. It never creates a token,
// writes browser storage, authenticates, or changes the product session module.
export const getClientId = () =>
  fixtureState() === "guest" ? "" : FIXTURE_ACCOUNT_ID

export const getRole = () =>
  fixtureState() === "guest" ? SESSION_ROLES.PLAYER : SESSION_ROLES.MANAGER

export const getToken = () => null

export const isExpired = () => false

export const ensureSession = () =>
  Promise.reject(
    new Error("Account authentication is outside this local layout fixture"),
  )

export const clearToken = () => {
  throw new Error("Session writes are outside this local layout fixture")
}

export const setToken = () => {
  throw new Error("Session writes are outside this local layout fixture")
}

export const markExplicitLogout = () => {
  throw new Error("Session writes are outside this local layout fixture")
}
