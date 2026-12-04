# Production UI acceptance evidence, successful attempt 3

Completed 2026-12-04 06:15:49 UTC against https://tadazz.com/studio/activity. Six acceptance groups passed with zero browser errors. The isolated browser closed with no owned processes remaining.

All screenshots contain only the explicitly marked synthetic QA tenant. The displayed example.invalid email is synthetic. The event-detail dialog labels its actor Automated tests and its evidence Browser observed; its analytics-session value is a pseudonym, not an authentication credential. No real customer records or owner session were used.

The seven original PNGs and result.json are byte-for-byte copies of the successful run. A visual review confirmed the desktop, mobile, Hebrew RTL, live-detail, timeline, funnel and scoped-errors layouts. PNG text metadata is absent. JSON receipts were checked for credential-shaped values and non-synthetic email addresses. The worker receipt omits process IDs and private paths.

Attempts 1 and 2 failed and remain separate in ../production-ui-attempts/. Attempt 2 isolated an unfinished Playwright response.finished notification for a keepalive collector POST. The successful runner uses bounded ordinary API inspections and verifies the exact newly submitted event ID in the authorised stored-event API. Independent release-owner checks confirmed collector response-body completion, durable storage and idempotency. The final run used official Chromium 156 revision 1248 matching Playwright 1.64.

These are phase-1 UI receipts. Release-owner session revocation and private-file cleanup are separate gates and are not certified by this directory.
