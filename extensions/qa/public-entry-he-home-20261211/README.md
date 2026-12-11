# Public entry screens and Hebrew Home baseline

Actual original browser captures, 11 December 2026. These are before/current public observations, not new-source renders.

## Confirmed finding

The Hebrew Home UI displays its synthetic demo question and four answers in English. The actual `HomepageShowPreview.tsx` on frozen872 and last-reported2fa contains those literal strings and explicitly forces LTR. A separate source-only correction is under review; no after capture or deployed fix is claimed here.

![Hebrew Home question before](images/tadazz-public-home-he-question-20261211.jpg)

## Scope and limits

Public login, signup, password-recovery and empty-PIN join screens were opened in EN and HE. The forms and labels in the settled frames are readable at desktop size. No credentials were entered; no reset code, account, join, purchase or customer write was submitted. Language selection and demo pause were the only state changes. The served production commit is not bound.

The original full-page HE login frame is visibly shifted/clipped; the later ordinary viewport has a centered form but was captured before its header finished appearing. Both originals are retained. The settled recovery and signup show normal width. We do not call this a persistent product overflow defect or claim complete settled HE-login/header acceptance. No mobile/tablet, physical-device, input validation, authenticated-account or complete animation acceptance is included.

## Original gallery

### EN login; empty form, no submission

![EN login; empty form, no submission](images/tadazz-public-login-20261211.jpg)

### EN password recovery; no reset request

![EN password recovery; no reset request](images/tadazz-public-password-recovery-20261211.jpg)

### EN signup; no account created

![EN signup; no account created](images/tadazz-public-signup-20261211.jpg)

### EN join; empty PIN, no join

![EN join; empty PIN, no join](images/tadazz-public-join-en-20261211.jpg)

### HE join after ordinary language selector

![HE join after ordinary language selector](images/tadazz-public-join-he-20261211.jpg)

### HE login original full-page capture has shifted/clipped transition frame; not accepted as settled layout

![HE login original full-page capture has shifted/clipped transition frame; not accepted as settled layout](images/tadazz-public-login-he-20261211.jpg)

### HE recovery ordinary viewport; no horizontal document overflow at observation

![HE recovery ordinary viewport; no horizontal document overflow at observation](images/tadazz-public-password-recovery-he-20261211.jpg)

### HE login ordinary viewport, centered readable form; header transition not fully present in this frame

![HE login ordinary viewport, centered readable form; header transition not fully present in this frame](images/tadazz-public-login-he-viewport-20261211.jpg)

### HE signup settled ordinary viewport

![HE signup settled ordinary viewport](images/tadazz-public-signup-he-20261211.jpg)

### HE home paused winner; localized heading with English sample name

![HE home paused winner; localized heading with English sample name](images/tadazz-public-home-he-20261211.jpg)

### HE home paused question; all question/answer copy still English

![HE home paused question; all question/answer copy still English](images/tadazz-public-home-he-question-20261211.jpg)

All exact bytes, dimensions and hashes are in [CAPTURE_MANIFEST.json](CAPTURE_MANIFEST.json). No image was resized, retouched, reconstructed or synthesized.
