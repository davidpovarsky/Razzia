# Original iframe Razzia timing baseline
Product source: 74be508e60e8c9c978e1b3b37bc577cab60bf0f2.

This is an intentionally retained failing browser acceptance result before the product correction. Chromium used the actual issuer, MCP client, AppBridge, original native iframe, native answer selection, Reveal, Pause/Resume and Replay. Two pictures were selected through the actual semantic asset editor, saved exactly once and decoded by the browser. No production data or accounts were used. The issuer's intentional zero vote totals remain unchanged.

Five embargo assertions failed. The toolbar disclosed the wrong-answer verdict at clock 0 ms (text) / 31 ms (mixed pictures). Native text colors disclosed correctness at clock 283 ms. Pause held the original result clock at 812 ms (text) / 717 ms (mixed) through more than 3.2 seconds of wall time; the premature verdict persisted. Later resume and Replay worked, and no JavaScript/network/CSP error was observed. Native image result evidence remained empty even after the 3-second boundary.

The 10-second cold-start failure from the separate post-clock run is preserved separately. This run uses a bounded 45-second original-host readiness gate with measured timestamps. It does not relabel the earlier failure.

The subsequent QA source adds two stricter checks not executed in this baseline: every sampled early frame, and stored native image correctness after 3 seconds. The raw receipt is unchanged.
