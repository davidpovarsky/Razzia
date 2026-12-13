# Class Files public timer: bounded playback check

A manual check used the real visible controls at https://tadazz.com/?view=preview&game=classroom on 11 December 2026. Viewport: 1348 × 926; Hebrew interface; public desktop Chromium.

| UTC observation | Actual visible state |
| --- | --- |
| 12:15:48.703 | Resume clicked from question 1, phase 2/28; timer 00:25. |
| 12:15:54.700 | Timer progressed to 00:20; Pause control available. |
| 12:15:58.736 | Pause clicked; timer 00:16; control changed to Resume. |
| 12:16:21.085 | Same question and phase, timer still 00:16 and Resume control still displayed. |
| 12:16:44.880 | Sound restored to muted through the actual accessibility control; preview left paused. |

The two paused observations are 22.349 seconds apart. The screenshot was personally opened and shows the same paused timer. This confirms only the observed resume/pause behavior on this public question. It does not establish all phase transitions, native9, Home, mobile/WebKit, animation quality or acceptance of the source counter correction.

The served source revision was not independently bound. The original RTL counter inversion remains visible in this before-only screenshot. The first attempted Playwright role selector for muting had no match; a fresh accessibility read then identified the existing sound control and it was successfully muted. This selector lookup is not recorded as a product playback failure or a complete automated browser-suite result.

The JSON contains the actual captured accessibility observations and timestamps, without reconstructed intermediate states.

![Actual timer paused at 00:16](tadazz-public-classfiles-he-paused-20261211.jpg)
