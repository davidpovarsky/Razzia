# Inheritance labels in nine locales

Six design-inheritance strings now use the existing themes namespace. The real visible label and StudioSelect accessible name use the same localized key. No option values, inheritance mutation rules, reset rules or background controls changed.

The existing locale suite also identified five lobbyJoin keys absent in seven dictionaries. Their translations now match the meaning already used in English and Hebrew. LobbyPresentationSettings already reads these keys.

Run from the repository root:

    node extensions/qa/inheritance-i18n-20261204/browser-check.mjs

The browser fixture mounts actual ThemeScopeControls, StudioSelect/Radix, core inheritance functions and i18next. Only editor state and unrelated media/audio/fill controls are isolated. All nine languages passed visible labels/options, accessible name, keyboard selection and reset, real in-memory scope mutation, focus restoration and correct RTL/LTR. It does not claim full product styling or a signed-in customer edit workflow.

The 12 existing locale/Hebrew tests passed. Source lint has zero warnings/errors. acceptance.json records exact source hashes and parsed-value equality for everything outside the added keys, including the surrounding backgroundFill work. Failed fixture dependency-resolution attempts and the original missing-key failure are retained separately under .wave-evidence/inheritance-i18n.
