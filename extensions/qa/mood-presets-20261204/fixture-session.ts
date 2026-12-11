export const getClientId = () => "mood-synthetic-owner"

export const ensureSession = () =>
  Promise.resolve({ token: "loopback-fixture-only" })
