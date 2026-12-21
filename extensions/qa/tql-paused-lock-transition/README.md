# Paused native vote-lock transition regression

This fixture uses the original React `TadazzV4StageAdapter`, original
`planTransition` and `runSteps`, and real browser WAAPI animations.
It supplies clearly labelled synthetic authority snapshots at the component
boundary. It is not a Game/Socket.IO, PSP, PSTN or production acceptance run.

The observed original journey can pause while the native vote-lock decoration
is still unfinished. The director awaits that decoration before it calls
the result renderer. A live, already-authorized result snapshot must reach the
paused result clock without completing the percentages or exposing a verdict
ahead of the original 3000 ms information boundary.

The fixture records all native animation IDs, states and times before pause,
after pause, after a 400 ms freeze observation, after repeated transport authority
and after resume. It uses the real transition plan, never a substituted
Animation.finished promise or fake clock. A separate countdown case and
missing/negative/NaN/infinite authority and imperative-preview cases must keep
their existing pause behavior.

Run from the repository root with the existing Playwright browser cache:

```sh
QA_OUTPUT_DIR="$PWD/work/quality-lab/paused-lock-transition/unique-run" \
PLAYWRIGHT_BROWSERS_PATH=/mnt/development/tooling/tadazz/ms-playwright \
node extensions/qa/tql-paused-lock-transition/browser-check.mjs
```

The parent of the private output directory must already exist. The output leaf
must be new so existing evidence cannot be overwritten. The default is nine
cases in Chromium and WebKit, sequentially. `QA_CASES=survey,quiz` selects the
four critical baseline executions; `QA_BROWSERS=webkit` selects one engine.
Every selection is recorded in the receipt.

The component convergence guard is 3000 ms. That new logical-progress guard
is not an end-to-end latency SLA and does not replace or lengthen the original
show's 180-second case and 20-second expectation limits. All output stays under
the owned checkout's ignored work directory. No external origin is permitted
by the browser fixture.

Before accepting the repair, preserve the original failing source, run both
engines and the boundary cases, temporarily bypass only the qualified outgoing
transition settlement in the isolated checkout, require the same critical
checks to fail, and restore the exact source bytes. The original end-to-end
journey remains a distinct acceptance requirement.
