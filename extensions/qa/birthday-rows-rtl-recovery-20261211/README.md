# Birthday image-row alignment and RTL range — 11 December 2026

This is a narrow, independently deliverable follow-up to the actual public Birthday Preview recovery. Pick product commits **71a23a6800d7261ede916a018bdee67171821aa5** (native image-row alignment) and **bc80445e74be4598d30b1cd3962d872f43c1621c** (question-count isolation). The capture used combined source **cf35d5f5880f0b003b022b1a77e2f10513f3f3ec**. Its sibling Big12 changes do not affect Birthday and are explicitly **not accepted by this evidence**.

## What changed

One-line and two-line image captions previously gave cards different heights. The lower row moved the 03/04 badges and percentages by 19.993 physical pixels. Admitted native image rows now stretch each card to the shared row height, retain the 4:3 photo region and full caption, and place the percentage at the card bottom. No image, caption, game data or original palette changed.

StageIdentityV4 now isolates the numeric range in `<bdi dir="ltr">`. The actual Hebrew header reads **05 / 20**, while the Hebrew labels and original English question remain unchanged. This shared correction applies to every family using StageIdentityV4; it does not grant new responsive layout capability by itself.

## Actual public evidence

The real MarketingSite, GameViewer, API and digest-verified native runtime opened `/?view=preview&game=birthday-spotlight&lng=he`. The fixture made an ordinary privacy choice and used Pause, timeline keyboard navigation, ordinary wheel input, Expand/Collapse and viewport rotation. No forced clicks, injected consent, direct scrollTop mutation, customer account or substituted renderer was used.

| Image | Scope |
| --- | --- |
| [Before](evidence/before-birthday-he-real-wheel.png) | Exact independent-QA target SHA40cfe03f, public18/75, prior28e4 source |
| [Chromium after](evidence/after-birthday-spotlight-chromium-he-real-wheel.png) | Same question, real wheel, aligned lower cards/percentages/numbers |
| [WebKit after](evidence/after-birthday-spotlight-webkit-he-real-wheel.png) | Same actual public result in a fresh WebKit context |
| [Closed state](evidence/after-birthday-spotlight-chromium-he-closed-vote.png) | Public17/75, closed status above the answer list; list remains scrollable |
| [Landscape boundary](evidence/after-birthday-spotlight-chromium-he-landscape-control.png) | Existing landscape composition retained; not a new landscape readability claim |

All five images were opened personally. In Chromium, both lower cards end at672.4995px, both percentages at665.0578px and both number badges at704.8304px. In WebKit, the corresponding pairs are672.3893px,664.9476px and704.7202px. Each within-row difference is **0px**. The original 4:3 photos, visible captions and ordinary wheel access remain intact. The header is visibly05/20 and its computed `direction:ltr; unicode-bidi:isolate` is retained in the report.

## Scope and retained failures

The original combined five-case report is preserved without changing its failed overall status. Its two Birthday cases passed. Two sibling Big12 cases correctly failed because a palette variable produced dark badges on dark backgrounds; that separate repair remains outside this deliverable. The Through the Years case was only a numeric/admission baseline and did not accept its phone readability. `review-and-manifest.json` states these boundaries and contains the exact images, hashes and accepted Birthday results.

The canonical runtime build was6.811s,728,469,504-byte peak owned RSS,4,211 inputs. The combined actual public job was91.53s,1,059,229,696-byte peak, with no page/asset errors and both owned ports closed. Exact source hashes, generated native pins, runtime digests, frontend input hashes, Tailwind dependency evidence, source fixture and bounded wrapper are retained here. The generated pins are evidence only, not a product-file mutation. The frozen combined driver intentionally still reproduces the initial sibling failure; consult the scoped review rather than interpreting its exit status as a Birthday regression.

No all-scene, all-animation, physical-device, Through the Years layout or deployment acceptance is asserted. Engineering owns integration/deployment and Quality owns independent acceptance.

## Narrow delivery branch

This review branch starts at Crown phone PR48 ca9b2c9b24325319748bc60f2a8fb2a113a75b21, which contains immutable Engineering d578. It applies only the two Birthday/numeric source commits and their QA folder. Both complete product files are byte-identical to captured combined source cf35d5f5880f0b003b022b1a77e2f10513f3f3ec. No Big12 admission, color or later identity patch is included. The original combined report preserves the failed sibling Big12 cases. delivery-composition.json records the exact replay. Final combined application/build acceptance remains Engineering and Quality work.
