# Final production Activity UI acceptance

Application revision: 95c5b524575d3925d4a0f0df83637e3729a64c58  
Production: https://tadazz.com/studio/activity  
Browser result: **6 of 6 acceptance groups passed**  
Completed: **4 December 2026, 10:10:54 Asia/Hebron (08:10:54 UTC)**  
Browser and all owned processes closed: **08:10:55 UTC**

## Observed result

The final deployed interface passed actual HTTPS browser acceptance using the
explicitly marked QA account and its exact single-tenant administrator scope.
The native account and capabilities endpoints verified that scope before the
browser opened Activity. The event detail displayed the final application
revision listed above.

The six acceptance groups verified:

1. The verified synthetic account and exact single-tenant Activity administrator scope.
2. Production/customer defaults that exclude automated tests, followed by optional
   browser observation only after explicit consent.
3. An actual consented page navigation arriving through live SSE, durable event
   readback, and live pause/resume behavior.
4. All five scoped views and the account timeline, while global infrastructure
   information remained restricted to platform administrators.
5. Rejection of a foreign-tenant filter in the native interface, followed by a
   reset restoring production/customer defaults.
6. Mobile navigation and fit at 390px, plus Hebrew RTL at 834px, with seven labelled
   viewport screenshots.

The run submitted three consented page-observation batches; all three returned
202 and were read back through the actual API/UI. There were zero page errors,
zero cancelled response inspections, no worker timeout and no remaining owned
processes. The worker ran from 08:10:34 to08:10:55 UTC.

## Screenshots and interpretation

Every visible data record in these screenshots belongs to the explicitly marked
synthetic QA tenant. The interface is live production software; the records are
test evidence rather than customer activity. The screenshots visibly show the
Automated tests classification and the synthetic QA label.

| Image                              | What it shows                                                                                          |
| ---------------------------------- | ------------------------------------------------------------------------------------------------------ |
| synthetic-overview-desktop.png     | Original Tadazz desktop Activity overview and filters                                                  |
| synthetic-live-detail.png          | Actual browser-observed event, approximate country, pseudonymous session and final application version |
| synthetic-customer-timeline.png    | Authorized synthetic account directory label and activity timeline                                     |
| synthetic-funnel.png               | Actual ordered funnel counts, including truthful zero later stages                                     |
| synthetic-scoped-errors.png        | Scoped error view, empty result and explicit infrastructure restriction                                |
| synthetic-overview-mobile.png      | 390px layout and mobile navigation                                                                     |
| synthetic-overview-hebrew-ipad.png | 834px Hebrew RTL overview                                                                              |

All seven original PNGs were visually reviewed for readability, layout, correct
synthetic classification and absence of rendered Activity API errors. The event
detail's analytics-session value is a keyed pseudonym, not an authentication
credential. The only displayed email is the owned QA address under example.invalid.
No real customer information, passwords, access tokens or cookie values appear.

## Scope and evidence

This report covers browser phase 1. The release owner separately controls the
broader API/authorization/export checks and actual revocation of the temporary
sessions before their expiry; those outcomes belong to the release closeout
evidence. The browser left those temporary sessions untouched after closing.

The frozen browser runner is scripts/activity/production-ui-acceptance.mjs,
SHA-256 cbe0e00479ff2be600aa5e37b86329a482d58296c6f436fa01f914dcbae358ba.
It used Playwright 1.64.0 with the matching official Chromium headless shell
156.0.8078.4, revision 1248, in a fresh nonpersistent browser context.

Evidence is stored in docs/activity-intelligence/evidence/production-ui-95c5b524/.
The exact result, safe worker receipt, release handoff metadata and original PNGs
are bound by manifest.json and SHA256SUMS. JSON credential/JWT checks and PNG
metadata checks passed. The download archive includes exactly the seven PNGs
and result.json.

Historical evidence for application 1dc278d9, its earlier attempts and the original
production-ui-acceptance.md remain unchanged. Native gameplay acceptance and
the final bilingual privacy disclosure check are separately documented.
