# Original package acceptance: governed lobby reconciliation

## Requirement and change

The existing package question-sequence case and both package load cases demanded a package iframe while the real room was still in lobby. Under the currently approved shared joining design, those preconditions prevent the cases from reaching their original question, load and recovery checks.

The original owner requirements were read in full in Asana:

- [1221142426876881](https://app.asana.com/0/0/1221142426876881) approves real shared joining/roster behavior across themes. Its 6 December comment 1221201809281836 records the approved 893c/feca/6ec unified-lobby integration.
- [1221151734956951](https://app.asana.com/0/0/1221151734956951) requires the actual room PIN across themes, host and audience, including mandatory display for shared telephone lines.

The selected exact source fields are retained in original-authority.json. The business requirements prescribe joining behavior and visible PIN; the technical choice to keep the lobby outside the package sandbox is established by approved implementation 0177a017/893c1fd9. That distinction is an explicit inference from both sources, not a new owner quote. Related installed-preview correction 51f03877 was reviewed as implementation history, not used as the sole requirement authority.

The tests now require the visible root lobby and its PIN to equal the six-digit code returned by the original room API, with no package frame before Start. The sequence participant still joins through the original form and real room; the host still observes one connected participant. Both roles remain outside the package sandbox in lobby. After the real host presses Start, the original sequence still requires the actual installed package iframe, so native fallback cannot satisfy the question assertions.

For the two load cases, the original host and every audience display must show the governed lobby and actual room PIN. The exact installed layout requirements are moved to voting after Start. Forty Chromium displays and twenty WebKit displays remain open as originally specified. The heavy case also explicitly asserts its real package voting phase before the existing heartbeat fault. No existing post-Start assertion was removed or weakened.

The loadP50Ms/loadP95Ms fields now have an explicit loadMilestone label: governed lobby and actual room PIN before Start. They must not be presented as package renderer admission latency or compared to the old impossible pre-Start iframe oracle.

Only the two maintained test files and this evidence documentation changed. No application implementation, fixture/configuration, source-case identity, display count or timeout changed.

## Preserved acceptance

Everything in package-question-sequence.spec.ts from root-start-leaves-ready-lobby to its end is byte-identical to base 138266cd94ee1f6e0bdf53bbd7b33836648cbe47, with SHA256 1a87409b5a7473bf3693419b77240f6c49a5224ad18ab16c27187f5e8a6b778c. This preserves the real two-second visible-question sequence, 34 ms answers/timer skew limit, no early content, authoritative reading clock, same-frame and DOM continuity, player vote lock, actual SDK failure/fallback latch, and fresh-frame retry in the next question. Synthetic author/reviewer separation, upload/build/approval/install and all data checks remain.

Both original configurations are byte-identical. The sequence retains one Chromium case, 240-second case timeout, 20-second expectations/actions and 120-second package-build polling. The load case retains its 420-second limit and 40/20 display counts; the heavy case retains its 240-second default, 2.5-second paused observation and 9-second heartbeat fallback bound. Existing 10-second load pause, exact results, reconnect/reload, original room, theme and fallback geometry checks remain. The recorded post-Start body hashes verify preservation after removing only the explicitly documented new assertions and metric label.

## Verification and limits

- Exact original configuration discovery matches all seven operator source cases and thirteen execution identities: six runtime cases in Chromium/WebKit plus one sequence case in Chromium. This started no server or browser.
- Configured typed lint: two files, 233 rules, zero diagnostics.
- Formatting and whitespace checks pass.
- Initial lint failed before analysis because the shared dependency executable was absent from PATH. Its raw output remains. The retry used the already installed native tsgolint binary by process-local PATH, without changing dependencies or rules.
- **Actual isolated package runtime acceptance is NOT_RUN here.** Docker is unavailable on this host. The mandatory same-revision operator CI lane must build/run the original worker, compiled runtime and browser, and retain its actual result. Source/discovery checks are not a substitute for that execution.
- This change does not prove live PSTN, provider billing, production game acceptance, complete visual parity, or absence of later package defects.

The earlier installed-preview c22 failures and 51f historical diagnostics remain in their original locations. They are not replaced by this reconciliation. No browser case was removed or added to the original 153-case ledger.
