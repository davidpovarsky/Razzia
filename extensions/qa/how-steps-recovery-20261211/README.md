# How-to step number overlap recovery

Status: source ready; new rendering is not yet run. The actual production before failure is preserved unchanged.

The How page placed03 behind the projector top bar. The numeral is a span in HowToPlay, separate from the SVG. Absolute4px/6px positioning put it in the later filtered illustration's paint area. The same component serves the compact three-step homepage and full four-step guide.

The scoped CSS puts the number in normal block flow, preserves its original inset as padding and reserves a logical bottom gap. Both visual and card have automatic height; original artwork, fonts, colors, copy, navigation and responsive grid rules remain unchanged. RTL inherits start alignment.

## Product source

- Base: `872f97669a15c5b53248226137b67bca46412812`.
- Product commits: `3dede6a4c7ab0cdba8ea3db93a8317d3dfd0beba`, then `b6e346c27c902bc08132448b2f1f58eb6325f7eb`.
- Only product file: `extensions/src/site/web/marketing/walkthrough.css`.
- Relevant baseline component/SVG/CSS bytes are identical at2fa and872. Source equivalence does not claim a newly measured deployment revision.

## Actual public before images

![How page before](before/tadazz-public-how-20261211.jpg)

![Step03 overlap before](before/tadazz-public-how-step03-20261211.jpg)

SOURCE_RECEIPT.json records hashes, dimensions, capture provenance and independent copies. Both originals were personally opened. No image was altered or regenerated.

## Remaining acceptance

CAPTURE_PLAN.json prepares twelve actual component views: compact3/full4 steps, EN/HE, desktop/tablet/phone. The later bounded run checks number/SVG separation, automatic height, RTL, original links/arrows and screenshots. It remains behind the coordinated runtime queue and must retain failures and prove physical closure. No new unit tests were added for this CSS-only change.
