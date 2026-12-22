# Fork decisions

Deliberate decisions, owner requests and deviations. Read this before changing
or reverting existing behavior. Never invent a reason: write "reason not
recorded" when it is unknown.

## 2026-12-22: Birthday Spotlight round four has its own film

- **Request:** the owner asked for the missing "In the Spotlight" animation, to
  match the delivered films of rounds one to three.
- **Decision:** the film is rendered from the supplied artwork by
  `extensions/qa/birthday-spotlight-film/build.mjs`. It lives in `1.2.0/motion`
  because published `1.1.0` files are immutable; the other films stay there.
- **Text position:** the title sits left of centre, unlike the other rounds,
  because this artwork has its star on the right.
- **Saved games:** rounds saved as "static" stay static. Only newly created
  games get the film by default.

## 2026-12-22: A held birthday round shows its text in full

- **Problem:** pausing froze the title's fade at its first, invisible step, so
  a round opened or paused in the preview had no title or subtitle.
- **Decision:** `birthday-motion.css` holds the finished step of the fade while
  paused. Removing the negative `animation-delay` brings the blank title back.
- **Guard:** `birthday-motion.test.ts`, "shows the title and subtitle in full
  when a scene opens paused".
