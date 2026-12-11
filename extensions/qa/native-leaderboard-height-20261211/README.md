# Number Quest and Time Travellers: leaderboard height evidence

**Before evidence only. The new product candidate is not visually accepted, and this gallery contains no after PNG.**

These four original PNGs were produced on source `8940ee97283bfc0b1c91a162f3f46b2d47a54b0e` by the authenticated native `ThemeSandboxHost` / package `runtime-access` path in hosted run `48781811245`. The data is synthetic; these are not customer games. The screenshots do not establish actual public GameViewer admission, a private install/select/save/reopen journey, or production acceptance.

The exact original report is SHA256 `90598c513b417b23c4cff258e6a0751d2a13f54ab34152a32a44e75201ffcb4a`. Number Quest review `1d8bbcd1…` and Time review `40453d8d…` authenticate the file identities and retain the visual limitations. Full paths and hashes are in [EVIDENCE.json](EVIDENCE.json). All four images were opened again while preparing this gallery.

## Captured problem

On the Hebrew phone initial view, the fifth participant's 9,800-point line is partly clipped by the internal ranking boundary near y775. On the English desktop view, all five names and scores are readable, but the fifth card's lower border/padding is clipped near y759. The source sets the ranking list to `max-height:65vh`, with `67vh` on phones, and `overflow-y:auto`. **Scrolling exists in source; these images do not prove ordinary gesture/scroll reachability or permanent inaccessibility.**

This layout predates `8940`: the same height/overflow rules exist in source `41fd7c88dfb0a18e67bea2947a2defacf3225181`. The two package CSS files are byte-identical between captured `8940` and integration baseline `e0e1598b5ff11b32dcd188418475b9aae9abe381`. This is a retained layout limitation, not a newly established `8940` regression. Later answer/footer/percentage fixes remain separate and must be preserved.

## Original four cases

All four use the leaderboard scene, paused playback and reduced motion. The phone fixtures retain the long Hebrew first-place name and large score from the original case.

| Theme | Locale | Viewport | Before image |
|---|---|---|---|
| Number Quest original 1.2.0 | English / LTR | 1365×768 | [Desktop](number-quest-en-desktop-leaderboard.png) |
| Number Quest original 1.2.0 | Hebrew / RTL | 390×844 | [Phone](number-quest-he-phone-leaderboard.png) |
| Time Travellers original 1.0.0 | English / LTR | 1365×768 | [Desktop](time-travellers-en-desktop-leaderboard.png) |
| Time Travellers original 1.0.0 | Hebrew / RTL | 390×844 | [Phone](time-travellers-he-phone-leaderboard.png) |

### Number Quest — desktop before

![Number Quest English desktop leaderboard before correction](number-quest-en-desktop-leaderboard.png)

### Number Quest — phone before

![Number Quest Hebrew phone leaderboard with clipped fifth score](number-quest-he-phone-leaderboard.png)

### Time Travellers — desktop before

![Time Travellers English desktop leaderboard before correction](time-travellers-en-desktop-leaderboard.png)

### Time Travellers — phone before

![Time Travellers Hebrew phone leaderboard with clipped fifth score](time-travellers-he-phone-leaderboard.png)

## Required candidate check

After Engineering builds the two corrected packages from the exact final source, reuse the existing authenticated native harness and these same viewport, locale and snapshot settings. Open the resulting images and verify complete rank/name/score visibility, the lower edge of the fifth card, retained original art/type/RTL, and ordinary list scrolling to the final entry. Exercise the same-case exceptionally long heading control so the header cannot consume the list's usable height. Preserve the existing harness's resource caps, serial admission and physical closure requirements; this gallery introduces no runner, expanded acceptance denominator or altered resource contract.

Candidate product source is `5c34d9e68b43f65903a57dad017a18d9072327af`, a child of the unchanged `e0e1598b…` integration baseline. **Candidate runtime: NOT_RUN.** Fresh package build hashes and after images remain pending. A successful automated run alone will not mark the layout accepted.
