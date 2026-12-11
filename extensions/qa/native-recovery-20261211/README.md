# Native design recovery fixture

This is a finite adaptation of the retained Big12, Perfect Pair and home-cover native fixtures from 2026-12-10. It imports the actual TadazzV4Stage, StageAdapter, authoring factory/converter/director, FullShowScenes through the native stage, CatalogueGameDemo, Catalogue and ReferenceCanvas. It does not replace product renderers.

## Source and style fidelity

The before build compiles the entire clean exact 2fa1fb9c2d8cf66725f99c16f7c1d42d4dd712a7 tree. The candidate is a separate clean tree with an exact full SHA supplied on the command line. Source HEAD and tracked cleanliness are checked before compilation and after capture. Build input hashes, esbuild metafiles, source fixture and runner copies, PNG hashes and observations are retained.

The fixture loads the production Rubik font import and packages/web/src/index.css. The global CSS and the ReferenceCanvas ShadowRoot native.css are compiled with the installed Tailwind 4.3.3 node compiler and Oxide scanner; dependencies and compiled CSS hashes are recorded. Vite's single eager locale glob is expanded using the exact local JSON resources. Other CSS is imported unchanged. Public media, fonts and sounds are read only from the corresponding source commit's public git blobs. External requests are blocked.

Legacy saved PP content uses the exact 2fa celebration-games.ts bytes with the candidate's native converter, director and renderer. New PP instructions use the current factory. Text answers and leaderboard teams are deterministic synthetic inputs. Image answers and image results use the actual authored image+caption question from the factory, with synthetic vote counts. Hebrew long text is an explicit synthetic authored edit; existing English artwork/content is retained.

## Bounded runtime

Use the existing dependencies and browser cache. No install, network build or deployment is performed.

```text
python3 /ABS/HARNESS/run-native.py \
  /ABS/CLEAN-2FA-TREE \
  /ABS/CLEAN-CANDIDATE-TREE \
  FULL_CANDIDATE_SHA \
  /ABS/NEW-EVIDENCE-DIRECTORY \
  /ABS/HARNESS/fixture.tsx \
  /ABS/HARNESS/native-check.mjs
```

The wrapper enforces a 240-second process deadline, 2 GiB RSS for its own process group and 150 MiB of output. The runner uses one compiler phase followed by one Chromium browser with sequential contexts on loopback port 45420. It closes its browser and server. No all-host reservation is used.

The current focused matrix captures PP text answers, actual image+caption answers and image results, and Big12 instructions in EN 1920×1080 and HE 390×844. It adds a before/after native PP public Preview at 1024×768, and candidate-only StarList/new-PP-instructions controls to check the production CSS bridge.

## Recovery run evidence

Evidence root: /mnt/development/projects/tadazz-design-native-evidence-a98c060f

| Run            | Candidate                                | Result                                                                                                                                                                                                  |
| -------------- | ---------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| native-pass-01 | 3c7f2a6bf810d210b52b8cbfad1305a100338d39 | 29 PNGs; retained initial failures. The old fixture omitted production global CSS and did not compile native Tailwind imports. Its source was recovered byte-exactly against the recorded fixture hash. |
| native-pass-02 | 2b1a1272a9a3f2ebd1a24f8377b133658a3a06b1 | Stopped before compilation: absolute Tailwind package directory had no CommonJS main. Corrected to the installed dist/index.js export.                                                                  |
| native-pass-03 | 2b1a1272a9a3f2ebd1a24f8377b133658a3a06b1 | Correct production CSS bridge; 20 PNGs, 53.806 s, peak 772071424 bytes RSS, 15251736 PNG bytes. Zero page/asset/request errors and no source drift.                                                     |

Each run's NATIVE_REPORT.json is evidence, not independent acceptance. The resource report and raw log are siblings of its directory.

## Visual observations on pass-03

The worker opened the actual PP HE phone text/image/result PNGs, Big12 EN projector instructions and PP iPad Preview. PP text is readable after the ink correction, and rows are compact after removing the leaked desktop row template. Image captions and percentages remain readable. Big12 instructions show plum text and a flat burgundy rule; the native iPad Preview fits its heading, cover, controls and details.

Generic magenta/cyan card-edge glints and broad shadows remain visible in PP answer captures. Number badges are below the card bodies; there was no overlap in these captured states. Root owns the remaining product decisions and corrections. These observations do not mark the whole theme accepted.

CAPTURED means a screenshot and its measurements were successfully recorded. Actual PNG inspection, independent Quality, physical iPad/Safari and authenticated Studio flows are separate and are not claimed by this fixture.
