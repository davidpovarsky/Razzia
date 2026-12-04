# Focused privacy disclosure acceptance

This is isolated real-browser evidence for the reviewed Activity privacy
disclosure and link patch. It was not run against production and did not use
production credentials, customer accounts, business actions, or payments.

Four focused acceptance groups passed at 2026-12-04T07:19:59.196Z. Fresh anonymous
English desktop (1440x1080) and Hebrew mobile (390x844) contexts used the actual
site, actual isolated Activity configuration API and official matching Chromium
156 revision 1248. The browser opened and scrolled the localized notice using the
keyboard, checked explicit language and direction, verified the panel fits the
viewport, followed the policy link with Enter to the actual published anchor,
and selected Essential only. The actual rendered notice and policy contained the
30-minute cookie and 90/365-day retention disclosures.

No optional Activity POST or measurement cookie was created during either
context. Page errors were empty. The worker exited 0 without a timeout and
verified that all owned browser and isolated service processes had stopped.

Both localized notice screenshots and the public policy screenshot were visually
reviewed. They preserve the original Tadazz appearance, show readable English and
right-to-left Hebrew, and show the keyboard focus outline on the scrollable notice.
The public policy screenshot shows the new anchored Activity section. These are
viewport evidence images; the complete text is verified in the DOM and source,
not claimed to fit into a single screenshot.

The screenshots contain empty login forms and public policy text only. They
contain no customer information, credentials or authentication state. JSON
credential/JWT checks and PNG metadata checks passed. Raw server logs and private
fixture files are intentionally excluded.

The exact source hashes, runner hash, result and worker receipt are included in
the manifest. The public English policy, localized consent notices and publication
metadata were independently reviewed against actual cookie, collection, retention
and withdrawal behavior. Existing seller, terms, refunds and prior privacy sections
were preserved. Broader application validation is recorded separately.
