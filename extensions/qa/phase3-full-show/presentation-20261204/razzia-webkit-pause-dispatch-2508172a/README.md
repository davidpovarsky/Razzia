# Original MCP Razzia reveal acceptance
Product source2508172a900aca60b2bba8fa8f81a143a57cc1ae. The original widget was built from exact pinned sources; the same artifact was used for the initial run and the instrumented WebKit retry.

Accepted results:43 assertions in Chromium from the initial after-run, and43 in WebKit from the instrumented retry. The43 checks cover text quiz, real semantic two-image/three-text quiz, and an actually authored survey with images; local selection, early embargo, a real Pause before3 seconds held for3.25 seconds, Resume, late stored correctness, image decode, Replay and unchanged authored content/revision. Every sampled result frame before3 seconds remained free of correctness. Survey frames contained no correct solution. No live votes or nonzero percentage ramp are claimed.

The first WebKit attempt is retained with its true FAIL status: mixed-image Pause was acknowledged at3628ms and therefore did not meet the required pre3s hold. The successful retry keeps the guard, requests the real control before collecting a large DOM snapshot, and records requested time, enabled state, trusted pointerdown/click and acknowledged elapsed. No forced click, clock modification or mocked renderer was used.

The accepted Chromium receipt is in the sibling razzia-reveal-after-2508172a directory; the accepted WebKit receipt is here. Do not relabel the initial combined run as a full pass.

Visual review additionally found that text-only cards inside the mixed image grid show ImageOff placeholders, while valid images have a shallow image region under result overlays. This is recorded in acceptance.json and assigned to the themes lane; functional timing acceptance does not claim that visual issue is solved.
