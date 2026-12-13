# Actual bilingual player entry

Observed URL: https://tadazz.com/game

Both screenshots were captured through cloud Chromium, saved without image modification and opened for visual inspection. The current served source revision is unbound. Each frame is1363×936 pixels.

## Hebrew

![Actual Hebrew player entry](player-join-he.jpg)

The heading, six empty code boxes and CTA fit without visible overlap. A read-only DOM observation confirms all six inputs are LTR and ordered from x466.5 through x833.17, increasing left to right.

## English

![Actual English player entry](player-join-en.jpg)

The visible language selector changed the page into English; heading, label, input labels and CTA updated. The original Hebrew selection was restored through the same control and verified in the accessibility tree.

## Boundaries

No code was entered and no game was joined. This does not validate a live room, player transitions, scoring, sockets, mobile layout, physical iPad or any new source candidate. Exact saved UTC timestamps, sizes, dimensions and SHA-256 values are in JOIN_ENTRY.json; approximate minute tags in the upload filenames are not capture-time authority.
