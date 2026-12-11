# Native design recovery — visual review

These eight unedited screenshots were captured from actual Tadazz components and then opened for visual inspection. They show specific native layout changes and a preserved public preview surface. They are not an independent Quality sign-off or proof that every Tadazz screen has passed.

The complete PNG hashes, exact source commits, compiled bundle hashes, original capture fixture/driver snapshots and resource measurements are in [manifest.json](manifest.json). The linked PNGs are byte-for-byte copies of the captured files; no image generation, repainting, cropping or compositing was used.

## Phone readability

| Surface                                    | Exact 2fa baseline                                                                                   | Candidate                                                                                                 |
| ------------------------------------------ | ---------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| Perfect Pair text answers, Hebrew, 390×844 | ![Before: small letterboxed native answer stage](before-pp-answers-phone-he.png)                     | ![After: readable native portrait answers with inline cream number badges](after-pp-answers-phone-he.png) |
| Big12 instructions, Hebrew, 390×844        | ![Before: letterboxed instructions with tiny pale body copy](before-big12-instructions-phone-he.png) | ![After: native portrait floral frame and dark plum live copy](after-big12-instructions-phone-he.png)     |

The PP candidate is source `71dee44db19512d9defd23226f12a0db22b41e8e`. It has readable cream answer text, reserved inline number badges, compact rows and no inherited cyan/magenta edge glint. Text, image-caption and result states were also opened at 390×844 and 1920×1080. The scoped Birthday and Through Years projector controls retained their own palettes.

The Big12 full-phone candidate is source `da444adaefca70b08872db26e391fbfd9b1d0fe1`. It retains the original resolved floral artwork and the native live title/body. The frame uses nine-slice layout so the corners remain recognizable on a tall surface. The typography remains dark plum against the pastel field.

## Big12 Star List and a short host

| Full phone: all five ranks                                                     | Short host: after a real wheel gesture                                                             |
| ------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------- |
| ![Big12 native Star List, Hebrew, 390×844](after-big12-star-list-phone-he.png) | ![Big12 short host scrolled to the lower ranks, 390×600](after-big12-star-list-short-scrolled.png) |

The original-derived ribbon and trophy assets are reused with their existing repository provenance; these captures do not assert that reconstructed assets are byte-identical to historical artwork. The names, ranks and seven-digit score stay live text. English projector and full-phone captures were also inspected.

The 390×600 capture is exact source `072bf5894e9ec335ee0e254a948ddc40771c4a3d`. A real hover and wheel over the center name area moved the outer ranking from scrollTop 0 to 591; its logical scrollHeight/clientHeight were 1316/725. The last ranks and scores are reachable while the artwork stays in place. Two earlier real interaction failures were retained and fixed: inherited pointer-event suppression, then nested name overscroll containment. No force click, direct scrollTop assignment or injected product style was used for this final acceptance check.

Big12 portrait admission is deliberately restricted to default native interludes and a nonempty five-rank Star List. The native unit checks cover the rejection of custom backgrounds/geometry and other slots. Actual captures retained canonical layout for authored geometry, empty data, a three-rank podium and missing trophy art. The corrected 376×211.5 embedded fixtures also remained canonical landscape.

## iPad-size public preview preservation

| Exact 2fa baseline, 1024×768                                                                 | Candidate, 1024×768                                                                          |
| -------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| ![Baseline actual CatalogueGameDemo public preview shell](before-pp-public-preview-ipad.png) | ![Candidate actual CatalogueGameDemo public preview shell](after-pp-public-preview-ipad.png) |

These two PNGs have the same SHA-256. This is a preservation control: the actual cover, heading, close/fullscreen controls, playback row and details area fit. It is not evidence of a new fix to this view, acceptance of later catalogue question chapters, authenticated Show Preparation, or physical iPad/Safari testing.

## How the evidence was produced

The fixture uses actual TadazzV4Stage, TadazzV4StageAdapter, the authoring factory/converter/director, FullShowScenes through the native stage, CatalogueGameDemo and ReferenceCanvas. It loads the production Rubik font import and web index.css. Both global CSS and ReferenceCanvas ShadowRoot native.css are compiled by the installed Tailwind 4.3.3 node compiler and Oxide scanner. Assets, fonts and sounds are served from the exact source commit's public git blobs. Remote requests are blocked.

The base source is `2fa1fb9c2d8cf66725f99c16f7c1d42d4dd712a7`. Candidate source commits are recorded separately for each image; a screenshot is never relabelled with a later commit. Text-answer and leaderboard data are deterministic synthetic inputs. Image questions are actual authored factory content with synthetic vote counts. Hebrew long text is an explicit synthetic authored edit; retained English artwork/content remains English.

Source HEAD and tracked cleanliness were checked before and after each capture. Raw snapshots in [capture-sources](capture-sources) retain the exact fixture and driver bytes used by the selected runs. The maintained harness may subsequently be formatted without changing those frozen snapshots.

## Results and limits

- Pass-03 supplied the corrected production-style baseline. Earlier pass-01 screenshots omitted parts of the production style bridge and are not used in this gallery.
- Pass-04 established native Big12 full-phone geometry and identified the remaining outer PP glint. Its two embedded controls had a fixture containing-block error and were superseded by pass-05.
- Pass-05 verified the final PP paint fix and the corrected embedded controls. Its short-host hover failure was retained.
- Pass-06 admitted pointer input but revealed nested name scroll trapping. A separate sealed-bundle probe showed that a wheel over a rank scrolled while the same wheel over a name did not.
- Pass-07 verified the actual corrected name-area wheel gesture in 13.558 seconds, with 611,979,264 bytes peak owned RSS and no page/asset errors.

These are finite local Chromium captures using synthetic data. Independent Quality, deployed acceptance, physical devices, other Big12 scene families, unrestricted long-content combinations, and authenticated Studio/account/payment flows remain separate work. Successful capture or unit tests alone are not a visual pass.
