"use strict"

// Observations use the existing protected backend credential. A bounded,
// best-effort side channel can never delay an audio response or a keypad answer.
function createActivityReporter({
  endpoint,
  secret,
  enabled,
  request = fetch,
}) {
  let inFlight = 0

  return (payload) => {
    if (!enabled || inFlight >= 8) {
      return
    }

    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), 1000)
    timer.unref?.()
    inFlight += 1
    Promise.resolve()
      .then(() =>
        request(endpoint, {
          method: "POST",
          headers: {
            "content-type": "application/json",
            "x-tada-pilot-secret": secret,
          },
          body: JSON.stringify(payload),
          signal: controller.signal,
        }),
      )
      .then((response) => response.body?.cancel())
      .catch(() => undefined)
      .finally(() => {
        clearTimeout(timer)
        inFlight -= 1
      })
  }
}

module.exports = { createActivityReporter }
