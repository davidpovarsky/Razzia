# Native design recovery fixture

This finite fixture adapts retained Big12, Perfect Pair and home-cover native QA fixtures. It imports the actual production components, factories, authoring converter, show director, CatalogueGameDemo and ReferenceCanvas; it does not replace the product renderer.

See the [curated visual review](evidence/README.md) and [source-hashed manifest](evidence/manifest.json) for the exact screenshots and their limits.

## Source fidelity

The entire before tree is clean exact `2fa1fb9c2d8cf66725f99c16f7c1d42d4dd712a7`. The candidate is a separate clean tree with an exact full SHA supplied on the command line. HEAD and tracked cleanliness are checked before and after capture.

The fixture imports production Rubik and web index.css. The web CSS and ReferenceCanvas ShadowRoot native.css are compiled with the retained Tailwind 4.3.3 node compiler and Oxide scanner. Vite's eager locale glob is expanded from the exact source JSON resources. Other CSS is imported unchanged. Public media, fonts and sounds come only from the appropriate source commit's git blobs; remote requests are blocked. Build inputs, bundle/PNG hashes, frozen fixture/driver sources and DOM observations are recorded.

Legacy PP content uses exact 2fa celebration-games.ts bytes with the candidate converter/director/renderer. New PP instructions use the current factory. Text answers and rankings are deterministic synthetic inputs. Image answers/results use an actual authored image-caption question with synthetic votes. Hebrew copy is explicitly synthetic edited content.

## Run

Use the retained compatible dependencies and browser cache. No install, deployment or customer account is involved.

```text
TADAZZ_QA_REQUIRE_FROM=/ABS/COMPATIBLE/extensions/package.json \
TADAZZ_QA_AFTER_ONLY=1 \
TADAZZ_QA_FOCUS=paint \
python3 /ABS/HARNESS/run-native.py \
  /ABS/CLEAN-2FA-TREE \
  /ABS/CLEAN-CANDIDATE-TREE \
  FULL_CANDIDATE_SHA \
  /ABS/NEW-EVIDENCE-DIRECTORY \
  /ABS/HARNESS/fixture.tsx \
  /ABS/HARNESS/native-check.mjs
```

Omit AFTER_ONLY to compile/capture both sources. Omit FOCUS for the full retained recovery matrix. `paint` selects PP text/image/results, Birthday/Through Years palette controls and the relevant Big12 guards. `short-scroll` compiles the exact candidate and performs only the actual short-host ranking wheel check.

The fixture root is a positioned host. An explicit 376×211.5 surface therefore constrains the real absolute native viewport, while the full-phone surface uses the viewport dimensions. Custom authored geometry and excluded native slots are tested without overriding their production admission logic.

The wrapper limits its owned process group to 240 seconds, 2 GiB RSS and 150 MiB output. One compiler phase is followed by one Chromium browser with sequential contexts on loopback port 45420. The browser/server are closed at completion. Other agents' processes are not measured or terminated.

## Evidence boundaries

The current source paths for retained dependencies are environment-specific and documented in the driver. The original output root was `/mnt/development/projects/tadazz-design-native-evidence-a98c060f`; selected exact PNGs and frozen source snapshots are now git-backed under evidence.

CAPTURED means evidence was recorded, not that the whole theme passed. The gallery documents actual opened images, retained failures and subsequent source fixes. Physical iPad/Safari, independent Quality, deployed tests, later public catalogue chapters and authenticated Show Preparation remain separate acceptance work.
