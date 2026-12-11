# Question and result frame spacing

**Status: source change reviewed and published; after-render acceptance is pending.**

Product commit: `e0afac5c246497920825ca7f5eaf5f7fb1d853dd`. Parent: `f5b48d5d12b765e2fafe75d433ae041784649971`. The four parent product files are byte-identical to Engineering composition `9ac01cf4a1c6f04b8eac908407b20c295a839c6d`. Apply this separate patch in a later coordinated composition; the frozen9ac producer remains unchanged.

## Observed problem

These four original screenshots came from genuine native package rendering on source8940 at1365×768. All question, answer and footer text is readable and separated. The Number Quest question and Time Travellers question/results have extra vertical whitespace that puts the lower outer frame below the viewport. Number Quest results is the retained control with a complete frame. This is a frame-fit finding, not a claim of missing answers or unreadable text.

| Theme and scene | Original document height | Observation |
|---|---:|---|
| Number Quest question |789px|Lower outer frame below768px viewport|
| Number Quest results |768px|Complete frame; regression control|
| Time Travellers question |808px|Lower outer frame below768px viewport|
| Time Travellers results |782px|Lower outer frame below768px viewport|

## Product change

Both themes now use `padding-bottom: clamp(18px, 2.5vh, 28px)` specifically for question and result scenes. Number Quest reduces only the top margin of its question body from `clamp(22px, 4.2vh, 40px)` to `clamp(18px, 2.4vh, 24px)`. Time Travellers removes the separate24px bottom margin outside its already-padded question panel.

Original fonts, font sizes, artwork, colours, answer dimensions, percentage layout, JavaScript and animation code remain unchanged. Long content can still grow naturally; this patch introduces no fixed height, maximum height or overflow clipping. Both previous leaderboard and Closing repairs remain byte-for-byte present. Only the two stylesheets and their matching manifest byte counts/SHA256 values change.

## Source verification and limits

Root and the delegated independent source reviewer read the actual four-file diff and matching QuestionScene markup. Removing only the explicit new declarations restores the parent CSS exactly. Restoring only the two stylesheet pins restores each manifest object. `git diff --check` is clean. This is source evidence, not an after-render pass.

The original images were all opened for visual inspection and copied byte-for-byte. Their exact hashes, source identity, original dimensions, source review and acceptance steps are recorded in [EVIDENCE.json](EVIDENCE.json). No customer data is present. The original34-image/28-scene native run is historical context; only these four before images form this gallery.

## Required acceptance

Build real packages from a composition containing this patch and bind their new archives/proofs/bundles to exact source. Run the same four EN desktop1365×768 question/results cases and open every after image. Check the complete lower frame, unchanged readable text and answer dimensions, four answers, percentages, correct-answer label and footer. Retain HE phone/tablet and long-content regression coverage; all answers and footer must remain reachable by natural scrolling. Keep the prior leaderboard/Closing checks. Do not mark complete from CSS or document geometry alone.

## Original before screenshots

### Number Quest — question

![Number Quest question before the spacing repair](number-quest-en-desktop-question.png)

### Number Quest — results control

![Number Quest results control before the spacing repair](number-quest-en-desktop-results.png)

### Time Travellers — question

![Time Travellers question before the spacing repair](time-travellers-en-desktop-question.png)

### Time Travellers — results

![Time Travellers results before the spacing repair](time-travellers-en-desktop-results.png)
