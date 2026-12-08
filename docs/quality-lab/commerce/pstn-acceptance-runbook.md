# Controlled PSTN and payment acceptance runbook

Status: **NOT_RUN — explicitly skipped by the user**. The user replied “דלג על בדיקה זו ותעד בasana” to the proposed real PSTN pilot. No calls were placed; no simulated result is promoted to a physical-call success. Do not place calls or repeat the authorization request.

The procedure below is preserved as an inactive reference for a future explicit scope change. Its prerequisites are not an active request for permission. Authentic PSP acceptance remains separate.

## Verified targets

Read-only live metadata is preserved in runtime-observations.json.

| Line          | DID           | Route/configuration evidence              | Default language                |
| ------------- | ------------- | ----------------------------------------- | ------------------------------- |
| UK shared     | +443306131984 | tadazz-phone-gateway, global PIN mode     | English in gateway source       |
| Israel shared | +972772263533 | tadazz-phone-gateway, global PIN mode     | Hebrew in gateway source        |
| UK A&A        | +443331124923 | tadazz-aa-sip-adapter, exact DID readback | Verify enabled audible language |

The gateway and activity proxy image digest observed on 2026-12-06 is sha256:db1888623e93a18cb9e4005a0142e01b3e6c503b029bbd7856144a5f41e7aa5e. The A&A adapter digest is sha256:376d5d9830b90bf1b3e214d635d4e8974551e7b6c8738fc90df02fba91d92a9b.

Global join is enabled. No active-game/invite override was present in backend, gateway, adapter or proxy at 22:30:14Z. Recheck these narrowly scoped flags immediately before calls, along with the accepted game SHA/image. Do not change legacy owner-specific targets merely to make a test pass.

## Archived prerequisites if the user reopens this test

The operator must supply an owned authorized handset and a means to place/terminate calls under that person's control, the named test operator, an approved labelled QA account and the saved quiz IDs privately, and a cost ceiling covering both caller and backend-provider charges. Verify actual tariffs before calculating or approving any total. Six two-minute calls means at most 12 call-minutes, not a known monetary cost.

Use existing authentic paid QA licences whose ownership and provider settlement can be verified. If those do not exist, obtain separate approval for exact purchase amount, currency, provider and account. A synthetic inserted grant cannot be presented as a real paid purchase. Call approval does not authorize checkout charges. Do not use or impersonate a real customer's account.

Confirm that the test room is isolated from customer games and labelled QA. Prepare a short known-answer game with four-option questions, controlled timing and a precomputed scoring oracle. Record saved-quiz identity, room UUID, licence grant and expiry privately. Public artifacts retain synthetic aliases or nonreversible references, not caller numbers, private room PINs, tokens or customer IDs.

Agree whether the owned test caller consents to recording. If recording is not authorized, use a time-stamped operator checklist of heard prompts/music/feedback with provider and server event correlation. API playback success alone is not audibility evidence.

## Minimal six-call pilot

| Call | Line          | Licence                               | Intended evidence                                                                         |
| ---- | ------------- | ------------------------------------- | ----------------------------------------------------------------------------------------- |
| 1    | UK shared     | 20 seats, QA quiz A                   | English prompt, wrong then correct PIN, audible music/question, DTMF, score and hangup    |
| 2    | UK shared     | Same 20-seat quiz A, fresh room UUID  | Repeat activation without new purchase, new call, preserved participant identity/counting |
| 3    | UK A&A        | 50 seats, QA quiz B                   | Actual SIP/provider route, enabled audible language, DTMF and native score                |
| 4    | UK A&A        | 250 seats, QA quiz C                  | Paid larger-tier actual call, correct metering and no minute quota                        |
| 5    | Israel shared | 100 seats, QA quiz D                  | Hebrew prompt, wrong/correct PIN, audible sequence, DTMF and score                        |
| 6    | Israel shared | Same 100-seat quiz D, fresh room UUID | Repeat paid saved-quiz activation and redial/rejoin correctness                           |

Each call has a two-minute upper bound. Stop the call if the bound is reached. This pilot covers three routes, four tiers and two saved-quiz repetitions; it is not proof of 250 simultaneous physical calls or every failure/load/language permutation. Record remaining acceptance rows separately.

## Per-call operator protocol

1. Check the exact accepted SHA/image and current routing flags. Verify only the QA room is selected and the paid licence is active with the expected cap.
2. Note time using UTC plus local display time, line alias, opaque handset reference and consent status.
3. Dial the verified number. Record audible welcome language and latency. Enter an intentionally wrong PIN once; confirm rejection without a participant. Enter the real QA PIN; verify the original host roster shows exactly one admitted caller.
4. Observe the enabled prompt/music/question sequence. Submit the predefined valid DTMF answer. Compare accepted option, question identity, server timing, reveal timing and score with the independently written oracle.
5. In designated questions, try an invalid digit, a rapid duplicate and a late key. Record actual rejection/revote behavior and score, without assuming that a successful API response means an audible success.
6. Hang up. Confirm provider/native closure and one final duration record. Repeat runs use a new physical call and the same stable participant, without increasing the seat count incorrectly.
7. For repeat acceptance, end only the owned QA room, create a different room UUID for the same saved quiz and start through original host controls. Verify no second purchase.
8. Record provider event/call references privately, minimized native/activity references, visible host evidence and authorized audio/checklist hashes.

Stop immediately on unexpected customer-room selection, unexplained payment/charge, inability to terminate, exceeded agreed budget/duration, or evidence that a customer game would be modified. Preserve the evidence and continue other isolated quality work.

## Evidence and acceptance

For every call, fill a receipt containing status PASS/FAIL/BLOCKED, UTC start/end, source SHA, image/config digests, line alias, actual enabled language, operator authorization reference, consent, saved quiz and room references, expected/actual PIN/DTMF/score, usage reconciliation and evidence hashes. Do not fill successful values in advance.

Accept a row only if the correct room, real audio, real DTMF, native score, identity and financial/usage records agree. Keep source simulation, provider sandbox, live paid transaction and real PSTN evidence as separate layers.

The wider matrix additionally requires repeated/expired/wrong PIN, both enabled languages, unsupported question mappings, all caps under authorized concurrent load, provider/network failure, delayed/replayed callbacks, real checkout/refund journeys and all browser modes. This small pilot does not close those rows automatically.

## Source provenance relevant to this run

The saved-quiz implementation supersedes c926's finite room-consumption remediation. Four independent legacy tests preserve the historical failed-start intent while granting full fixed validity and unlimited starts for one explicitly selected quiz.

Open Stripe PR19 is preserved by source comparison, not blind merge. Current Stripe client/config and pricing-display tests match its latest head exactly, and later ledger/saved-quiz work is already ahead. The unique historical owner note is retained in provenance with its original hash; it is not an override of current release gates and explicitly authorized no real charges.
