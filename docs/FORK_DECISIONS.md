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

## 2026-12-22: The Tadazz logo opens and closes a game, nothing in between

- **Request:** the owner wants the Tadazz logo only at the beginning, not on
  all game screens, and the same in every game.
- **Problem:** six separate headers and the winner screen drew the logo, and
  some designs hid it again with their own rules, so games disagreed.
- **Decision:** no game screen draws it. It stays in the shared opening, on the
  Family Mix-Up cover, on the join screen (`showsJoinScreenLogo` in `core/product-branding.ts`) and on the
  shared closing curtain. The ZZ mark on the story book, its curtain and its
  reveal counted as the logo and became a star. A show's own brand image is not
  the Tadazz logo and is unchanged; only its Tadazz fallback left game screens.
- **Layout:** round labels are centred, the winner cup is larger and the closing
  words sit in the middle, because they fill the space the logo left. Restoring
  the old positions leaves a lopsided header or an empty top half.
- **Published packages:** Staff Party, Number Quest, Time Travellers and Office
  Plot Twist packages draw a logo themselves and are immutable, so they still do.
- **Guard:** `platform-rules.test.ts`, "Tadazz logo in ..." and "Tadazz logo
  ownership". It covers every registered design and any new package version.

## 2026-12-22: Around the World is redesigned as version 1.2.0

- **Request:** the supplied "Around the World" design handover.
- **Decision:** the design is a new theme version. Published `1.0.0` and
  `1.1.0` are immutable and unchanged. The eight questions are unchanged.
- **Cover:** no text-free cover plate was supplied, so the cover holds the last
  frame of the opening film and draws the title as live text.
- **Typeface:** the design names Manrope, which is not bundled. Nunito Sans and
  Heebo stand in until the owner decides.
- **Question screens:** all question types share one ticket heading, although
  the mockups decorate each heading differently.
- **Winner:** the server sends final scores with this design's closing scene.
  Without them the closing has no winner to show. Other themes are unchanged.
  **Guard:** `package-leaderboard-metadata.test.ts`.
## 2026-12-22: Paused celebration screens keep their content

- **Problem:** a paused entrance stays on its first, invisible step. A display
  opened or refreshed during a pause lost the Perfect Pair titles, the Big 12
  correct-answer rosette and the Through the Years guide. The Through the Years
  tribute photo was also missing in a held preview.
  Perfect Pair drops its entrance once it is told that 4 seconds have played,
  so its titles were lost only in a pause before that, or with no time known.
- **Decision:** titles, rosette and guide hold their finished step. The photo
  holds the moment of the pause, because it belongs to a point in its film.
- **Kept on purpose:** the Perfect Pair podium names stay frozen while paused.
  The podium is not told how far it has played, so showing them could reveal
  the winners early. They appear on resume.
- **Guard:** `held-entrances.test.ts`.

## 2026-12-22: Fitted stage text keeps one size

- **Problem:** Perfect Pair titles shrank while on screen, from 64px to 36px in
  about four seconds, on the live site too. `StageFitText` measured its frame at
  the size an earlier fit had chosen. A frame that follows its text was then
  smaller on every pass, so the text shrank again.
- **Decision:** the shared fitter measures at the theme size first, as the
  shared answer fitter already does. Perfect Pair text slots now limit the text
  box itself, so long titles still shrink to fit, and leave room for the tall
  Heebo letters, so short titles reach their design size.
- **"How to play":** the Perfect Pair title moved down into the clear panel. The
  shrinking had partly hidden that it crossed the gold arch.
- **If undone:** titles shrink again. Without the slot limits, long titles are
  cut off, because the shrinking used to hide that.
- **Guard:** `stage-fit-text.test.ts`.
