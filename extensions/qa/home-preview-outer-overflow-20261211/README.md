# Home preview — 4d79 original captures and open viewport finding

**Status: HOLD.** This gallery preserves all12 original images captured from4d79cf42d31ca98761aa9f3de29fb5503e487891. The Hebrew stage correction is visible, but the English full viewport has a separate real clipping defect. The original driver exited1 with11 geometry findings and no page/runtime errors. No screenshot, assertion or raw outcome has been changed.

## What the images establish

| Case | Original images | Visual finding |
|---|---:|---|
| EN desktop,1363×936 |4|Question/ranking/winner stage crops are readable. The full viewport clips most of the marketing heading, description and actions at the left edge.|
| HE desktop,1363×936 |4|Question and all four answers, all ranking fields and full winner name/points are centered and complete. The previous073 rightward stage clipping is absent.|
| HE phone,390×844 |4|Question, rankings and winner remain readable; the12px/15px points-unit improvement is preserved.|

Root opened all12 current originals, Visual independently opened desktop8, and Goldy independently opened phone4. Their complete receipts are included. Source separately opened five current images and eight exact earlier controls and extracted the immutable coordinate comparison.

The recorded EN stage x position changes from567.84375 in e27/073 to240.84375 in4d79, a327px left translation in all three phases. Dimensions and y positions stay unchanged. The outer Home container still uses hidden overflow and its decorative glow extends24% past the right edge. This supports an ancestor-scroll hypothesis; the original driver did not record that ancestor's scrollLeft, so the precise trigger is not established.

## Current EN desktop originals

![EN question stage](images/current-4d79/home-en-desktop-question.png)

![EN full viewport — visible left marketing-copy clipping](images/current-4d79/home-en-desktop-question-viewport.png)

![EN leaderboard stage](images/current-4d79/home-en-desktop-leaderboard.png)

![EN winner stage](images/current-4d79/home-en-desktop-winner.png)

## Current HE desktop originals

![HE question stage](images/current-4d79/home-he-desktop-question.png)

![HE full viewport](images/current-4d79/home-he-desktop-question-viewport.png)

![HE leaderboard stage](images/current-4d79/home-he-desktop-leaderboard.png)

![HE winner stage](images/current-4d79/home-he-desktop-winner.png)

## Current HE phone originals

![HE phone question](images/current-4d79/home-he-phone-question.png)

![HE phone viewport](images/current-4d79/home-he-phone-question-viewport.png)

![HE phone leaderboard](images/current-4d79/home-he-phone-leaderboard.png)

![HE phone winner](images/current-4d79/home-he-phone-winner.png)

## Exact before controls

Both earlier EN full viewports contain the complete marketing copy and actions.

![e27 EN complete viewport](images/control-e27/home-en-desktop-question-viewport.png)

![073 EN complete viewport](images/control-073/home-en-desktop-question-viewport.png)

The073 Hebrew stage originals below show the previous rightward clipping that is absent in the new4d79 originals.

![073 HE question before](images/control-073/home-he-desktop-question.png)

![073 HE leaderboard before](images/control-073/home-he-desktop-leaderboard.png)

![073 HE winner before](images/control-073/home-he-desktop-winner.png)

## Provenance and next acceptance

IMAGE_MANIFEST.json pins all17 byte-identical independent PNG copies:12 current and5 controls. RECEIPT_MANIFEST.json pins the unchanged actual run, physical closure, source/asset postcheck, three visual peer reviews and bounded source diagnosis. EVIDENCE.json carries the exact3-case matrix and all11 original failure strings. The original report remains retained at its recorded absolute path/hash; this gallery does not relabel it as PASS.

The separate outer-container source draft is based on exact C8,0c51f4d707ea5f49e6c7bb698ac4bcaffa94d311, and has no after capture in this gallery. Its proposed scope is the marketing adaptation stylesheet only; it retains the inner4d79 clip and prior language/RTL/font/art/motion/phone fixes. C8 is not the captured source.

The next acceptance must reuse the original3-case/12-PNG Home workflow with its actual20-second native Play/Pause traversal,150-second wall limit,140-second active limit,40-second case limit,1GiB RSS,80MiB output,128MiB aggregate temporary allowance,one worker and zero retries. It must explicitly verify the full EN marketing heading/body/actions, preserve the complete HE stage, and preserve phone typography. No new runtime was performed to create this gallery.
