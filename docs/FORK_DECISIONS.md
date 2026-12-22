# Fork decisions

Deliberate decisions, owner requests and deviations. Read this before changing
or reverting existing behavior. Never invent a reason: write "reason not
recorded" when it is unknown.

## 2026-12-22: Birthday Spotlight uses Rubik throughout

- **Request:** the design brief asks for the licensed answer-card typeface on
  questions and answers alike.
- **Problem:** both named Georgia and the other screens named Inter. The site
  ships neither, so every device showed its own substitute.
- **Decision:** Rubik, which ships with the site and covers Hebrew. Perfect Pair
  and Through the Years share the Georgia rules and are unchanged.
- **Guard:** `final-screens.test.ts`, "sets the theme face on Birthday scenes".

## 2026-12-22: Family Mix-Up shows its name on the cover only

- **Problem:** the small name was the logo's companion. Once the logo had left
  the game screens, the name sat alone on the painted light bulbs.
- **Decision:** the logo and name stay together on the opening cover. Shared show
  scenes, such as phone instructions and story progress, use the dark shared
  stage, because their light text cannot be read on the cream studio.
- **Guard:** `platform-rules.test.ts`, "Family Mix-Up shared show scenes" and
  "Tadazz logo ownership".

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
  reveal counted as the logo and became a star. The story screens' stage picture
  had the logo painted in and gave way to the clean picture of the same stage.
  A show's own brand image is not
  the Tadazz logo and is unchanged; only its Tadazz fallback left game screens.
- **Layout:** round labels are centred, the winner cup is larger and the closing
  words sit in the middle, because they fill the space the logo left. Restoring
  the old positions leaves a lopsided header or an empty top half.
- **Published packages:** published package versions draw a logo themselves and
  are immutable, so games saved on them still do. Staff Party `1.2.1` and Office
  Plot Twist `1.0.2` do not; Staff Party keeps the logo on its opening cover.
  Number Quest and Time Travellers got no new package version, because new games
  use their built-in designs, which already follow the rule.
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

## 2026-12-22: Staff Party 1.2.1 and Office 1.0.2 keep all words on the screen

- **Problem:** the Staff Party cover picture had its own height, so on wide
  screens the title fell below the bottom edge. This layout appears on 4:3 and
  portrait screens, when the opening has its own media, or when the opening
  film's picture cannot load. With the film, long opening and round titles were
  cut inside their box. Both came from `1.2.0`. The Office music credit touched
  the curtain's gold fringe.
- **Decision:** the picture takes only the height that the title leaves free.
  Titles over 36 characters use smaller type. A paper strip keeps the title
  readable over the room picture. The music credit sits higher.
- **Versions:** `1.2.1` and `1.0.2` were not yet published, so they were amended.
  `1.2.0` and `1.0.1` are published and unchanged.
- **Guard:** `platform-rules.test.ts` and
  `qa/theme-package-fit/browser-check.mjs`, which fails on the old versions.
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
## 2026-12-22: The MCP widget stores its animation worker as text

- **Problem:** the release build of the self-contained chat widget failed. It was
  11 KB over the 4 MB limit after the new Around the World and Birthday styles.
- **Decision:** `compact-inline-workers.mjs` rewrites the dotLottie worker from a
  list of byte numbers to the same bytes as text. This frees about 320 KB. The
  limit and the artwork stay as they were.
- **If undone:** the widget build fails with "MCP static resource exceeds bound",
  which blocks every release.
- **Guard:** `compact-inline-workers.test.ts` and the size check in
  `build-full-show.mjs`.
## 2026-12-22: Celebration questions end before the clock

- **Problem:** in Perfect Pair the clock covered the last letters of one-line
  questions, for example "...belong to?". The clock had been enlarged to fit its
  artwork (4b155232), but the question kept its old width. Birthday and Through
  the Years use the same frame and had almost no room left.
- **Decision:** `--title-edge` in `celebration-stage.css` keeps the same clear
  distance on both sides, so titles also stand centred under the round plaque.
  Longer questions wrap to two lines instead.
- **If undone:** the clock covers the end of long one-line questions.
- **Guard:** `celebration-title-clock.test.ts`.
## 2026-12-23: Occasion games follow the approved question and standings designs

- **Problem:** compared with the approved handovers, Perfect Pair and Birthday
  Spotlight showed small answer cards and numbers, boxed percentages, and a
  question with a photo stood outside the ivory or blue panel. The Big 12 card
  artwork was stretched into zigzags. Standings text was too small for a hall.
- **Decision:** `occasion-gameplay.css` gives Perfect Pair and Birthday one shared
  landscape geometry with a skin each. The Big 12 card is sliced as a border
  image, so its waves keep their shape. Text and photo questions use the same
  answer card (`AnswerSlotV4`). The score has its own place in every phase, so
  answers do not change size when results arrive. Phones keep
  `native-portrait.css`.
- **Entrance:** Perfect Pair and Birthday questions and clocks now start large and
  shrink into place, as Big 12 and Through the Years already did.
- **"Votes locked":** the notice takes the empty place of the clock. The larger
  cards now reach the old position at the lower edge.
- **Whole words:** the shared text fitter allows a break inside a word. In these
  cards that cut "Manchester" in two, so the size goes down instead. The
  `!important` is needed because the fitter sets the rule inline.
- **If undone:** the screens differ from the approved artwork again, and the
  notice covers the lower cards.
- **Guard:** `occasion-gameplay.test.ts`.
## 2026-12-23: Perfect Pair standings use the floral arch, without a trophy

- **Problem:** the approved "Family Scoreboard" shows the floral arch and the round
  on its own line. The live screen showed a trophy on a plain stage.
- **Decision:** the catalogue title "The Family Scoreboard · Round 1" is split only
  for display. Any other title stays whole, so an edited title is never changed.
- **If undone:** the scoreboard no longer matches the approved design.
- **Guard:** `occasion-gameplay.test.ts` checks the catalogue wording.
## 2026-12-23: Big 12 podium boxes, one trophy and no text panels

- **Problem:** the podium was three flat cards instead of gift boxes. The winner
  screen drew the flat cup beside the filmed cup until the film started. Dark
  and cream panels lay behind the film titles, which the brief excludes.
- **Decision:** new gift-box drawings live in `the-big-12/1.5.0/assets`, because
  published version folders are immutable. The flat cup is only the fallback
  when the film poster cannot load.
- **If undone:** two trophies appear on the winner screen.
- **Guard:** `occasion-gameplay.test.ts`.
## 2026-12-23: Demonstration drawings are shown whole

- **Problem:** drawings with their own wording filled a tall frame, which cut the
  ends of "Replace with your photo", the handwriting samples and the instruments.
- **Decision:** only these named demonstration files use `object-fit: contain`.
  A customer's own photo still fills its frame. Whether Through the Years should
  show this wording at all is still the owner's choice.
- **If undone:** the captions are cut off at both sides.
- **Guard:** `occasion-gameplay.test.ts`.
