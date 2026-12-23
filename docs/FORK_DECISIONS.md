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

## 2026-12-23: Time Travellers starts without the pyramids question

- **Request:** the customer asked to remove "Which ancient civilization built
  the pyramids at Giza?" completely, without a replacement.
- **Decision:** the game has seven questions and opens with the printing press.
  The count on the site is taken from the questions, so it follows by itself.
- **If undone:** the rejected question returns as the first one.
- **Not changed:** games that customers already saved keep their own questions.
  The unmounted package publication `time-travellers` 1.0.0 is bound to the
  show and needs a new review before it can ever be mounted.
- **Guard:** `public-demo-catalogue.test.ts`, "starts Time Travellers without
  the removed ancient civilisation question".

## 2026-12-23: The editor holds a finished transition, it does not pause it

- **Problem:** Office round slides last one second, but their brushstroke and
  subtitle need about two and a half. The editor paused the slide at its end,
  so after Play the edited subtitle never appeared on the canvas. The full
  preview and the live game showed it.
- **Decision:** a transition that ran to its end counts as held, as in a live
  game, so its entrance can finish. A pause before the end keeps its frame.
- **If undone:** the subtitle is missing on the canvas after Play.
- **Guard:** `studio-scene-preview-model.test.ts`, "holds a finished transition
  instead of freezing its entrance".

## 2026-12-23: Occasion games follow the approved question and standings designs

- **Decision:** `occasion-gameplay.css` gives Perfect Pair and Birthday Spotlight one
  shared landscape geometry with a skin each. Photo questions use the same answer
  card (`AnswerSlotV4`) as text questions. Phones keep `native-portrait.css`.
- **Standings:** Perfect Pair shows the approved floral arch and no trophy. The Big 12
  podium uses gift boxes. New art is in new version folders, because published
  folders are immutable.
- **Rejected:** stretching the Big 12 card art (its waves became zigzags; it is now
  sliced as a border image), and drawing the flat trophy until the winner film
  starts (a second cup appeared beside the name).
- **If undone:** the screens differ from the approved artwork again.
- **Guard:** `occasion-gameplay.test.ts`.

## 2026-12-23: One themed join screen for every game

- **Request:** Goldy asked that every game, after the Tadazz opening, has its own
  themed join screen: phone number largest, PIN second, join steps, a paged
  roster and a short glow for arrivals, with gentle movement behind it.
- **Problem:** most games showed the same purple "JOIN THE SHOW / TADAZZ!"
  screen, the PIN was larger than the phone number, Family Mix-Up showed a raw
  text key, and Through the Years was almost black.
- **Decision:** `ThemedLobby` is one layout. `themed-lobby-skin.ts` gives it each
  theme's own picture and colours; the theme's own tokens are the default. It
  replaces the separate Family, Perfect Pair, Through the Years and Big 12
  lobbies. A background the host chose always stays visible. Pictures with a
  show name painted at the top are cropped, because the game has its own name.
- **Kept as they were:** Around the World, seating plans, the representatives
  list and package lobbies, which are approved or published designs.
- **Title:** the host's join title, or the game's own name. The Tadazz logo is on
  this screen under the decision "The Tadazz logo opens and closes a game".
- **Pages:** 30 callers to a page for 8 seconds in every theme. Perfect Pair (32,
  5 seconds) and Through the Years (20) now follow the same rule.
- **Phones held upright:** the join screen always has an upright layout.
- **If undone:** games lose their own join screen and the PIN outranks the number.
- **Guard:** `themed-lobby.test.ts` and `live-players.test.ts`.

## 2026-12-23: A room without a register names its callers

- **Problem:** every game starts with the setting "registered players". A room
  with no register counted its callers but never listed one, so the join screen
  stayed empty with "0 / 0" while people were connected.
- **Decision:** while a room has no register, live or saved, and no seating plan,
  that setting lists the connected callers. A caller without a name appears as
  the last four digits. With a register, unregistered guests stay private as
  before, and "Hide names" still hides everything.
- **If undone:** the join screen of a normal phone game stays empty.
- **Guard:** `public-directory.lobby-projection.test.ts`.

## 2026-12-23: Standings art is taken from the supplied originals

- **Decision:** Perfect Pair standings use the first frame of the supplied podium
  film. Through the Years uses the supplied register with a blank page, because its
  five painted rows cannot follow a live number of players.
- **Rejected:** the zoomed Mazal Tov arch (the heading ran over it) and masking the
  register (a ghost strip of its painted rows stayed visible).
- **Guard:** `occasion-gameplay.test.ts`, "ships every picture its styles ask for".

## 2026-12-23: A ResizeObserver notice does not stop a theme package

- **Problem:** the 3D Staff Party package stopped at its first scene change in
  the public preview: "Preview playback could not continue". Chrome announces a
  postponed ResizeObserver measurement as a window `error` event. The package
  SDK reported every such event as `RENDER_FAILED`, so the host dropped a theme
  that was still drawing correctly.
- **Decision:** the SDK ignores this one notice, only when the event carries no
  error object. Real exceptions and rejected promises still stop the package.
- **Scope:** the SDK is compiled into each package, so packages built earlier
  keep the old behaviour until they are built again.
- **If undone:** Staff Party falls back to a failure message or the flat theme
  when a scene changes.
- **Guard:** `package-runtime/runtime-error.test.ts`.

## 2026-12-23: Staff Party 1.3.0 follows the approved 3D pictures

- **Problem:** compared with the approved pictures, `1.2.1` broke words inside
  the answer folders ("cupboar-d"), cut text and results on 4:3 screens, drew
  the leaderboard as flat strips, and left an empty third place for one or two
  players. Its lobby list of names repeated the board that the host draws.
- **Decision:** a new version, because published versions do not change.
  Answers take the largest size that breaks no word. A question with a picture
  keeps the picture on one side and the answers on the other. The podium uses
  the three cabinets cut from the supplied film picture: up to 13 players stand
  on and below it, 14 to 43 beside it, and more in one list.
- **Films:** from `1.3.0` the round and podium films play once and rest on their
  last frame, because the words stand inside the moving paper and boxes. They
  looped since 28abcd0f; reason not recorded. Games saved on `1.2.x` keep the
  loop. The champion film still loops. Its score now stands on the blank gold
  plate in the film.
- **Kept:** the cover, the 34 questions, their order, identities and scoring.
- **Old games:** games saved with the flat `staff-party` theme or with an older
  package version keep that design. Nothing is migrated.
- **If undone:** new games return to broken words and cut screens.
- **Guard:** `staff-party-original/tests/scene-model.test.mts`,
  `staff-scene-motion.test.ts` and `qa/theme-package-fit/browser-check.mjs`,
  which now also paints questions, results, lobby and leaderboards.

## 2026-12-23: Staff Party asks its organiser for the missing photos

- **Problem:** four questions are about a photo that only the school has. They
  showed no picture and gave no hint that one is needed. The editor canvas drew
  raw tokens such as "[Location 1]".
- **Decision:** the public preview and the editor show an "Add your photo" print
  in the place of the picture. A live game never shows it, because its audience
  cannot add one. The editor canvas now shows the same neutral words as the
  game; the editor fields and the saved game keep the exact tokens.
- **If undone:** these questions look unfinished, or the audience is asked for a
  photo.
- **Guard:** `staff-placeholders.test.ts`.

## 2026-12-23: The theme frame keeps a light colour scheme over a film

- **Problem:** round, leaderboard and closing scenes were plain white in the
  public preview. The page is dark and the theme frame is light, and a browser
  paints a frame with a different scheme on solid white, which hid the film.
- **Decision:** the frame element is marked light whenever a film plays behind
  it, so it stays transparent.
- **If undone:** the films disappear behind a white screen in dark pages.
- **Guard:** `platform-rules.test.ts`.

## 2026-12-23: Office 1.0.3 carries no private client's marks

- **Problem:** Office `1.0.0` to `1.0.2` contain a private client's logos and
  event title in `closed`, `last-frame` and `palette-trophy`. The approval of
  19 December covers the design, not those marks.
- **Decision:** `1.0.3` uses the supplied clean canvases, and `how`, `round` and
  the trophy are retouched in the picture itself. The title comes from the game.
  New games start on `1.0.3`. Published versions stay unchanged, so games saved
  on them still show the marks until the owner decides otherwise.
- **Rejected:** covering the marks with panels, crops or blur, which the design
  owner forbids and which left visible blank boxes in `how` and `round`.
- **Guard:** `withheld-media.test.ts`, and publication refuses these files.
## 2026-12-23: One theme document for the whole room

- **Problem:** the display of a package game loaded a new sandbox document at
  every question, and a hidden document is an empty stage. Staff Party was blank
  for about half a second a question, 2.4 seconds on a slow computer and up to 12
  on a busy server, while the clock ran. Office kept its document, but a renewed
  ticket changed its address and reloaded it once the ticket was four minutes old.
- **Decision:** a room, role and theme release has one document. It stays through
  all questions, and the last picture stays until the next one is complete. A
  picture that is not ready within 1.5 seconds no longer holds the screen.
- **Security:** nothing is weaker. The ticket only admits the load; the document
  never uses it again, because its policy forbids connections and its assets are
  embedded. The sandbox, opaque origin, policy, message channel and the check of
  room, question, epoch and role on every message are unchanged. A new document
  still needs a fresh ticket, and another room, role, theme or release always
  gets a new document.
- **Rejected:** a second hidden frame that loads ahead (twice the memory on a
  slow computer) and a longer ticket (it would weaken the admission).
- **If undone:** the stage is empty at the start of every question.
- **Guard:** `question-family.test.ts` and `qa/package-stage-continuity.mjs`.

## 2026-12-23: Office cards enter before the vote is shown

- **Problem:** both published Office versions show their cards at once when a
  vote begins. With late photos the title was still moving, and stood with half
  the clock on text-only cards for one to two seconds.
- **Decision:** the host keeps the display on the package's own card entrance
  until the title has settled (1.3 seconds, 3.2 when a photo is missing). The
  real clock and the votes run on. Published packages stay unchanged.
- **Guard:** `question-family.test.ts`, "answer card entrance".

## 2026-12-23: Staff Party writes its own staffroom register

- **Decision:** from 1.3.0 the package draws the join screen of "One themed join
  screen for every game" in its folder and paper design, and the platform adds no
  board below it. Published versions keep the platform's board.
- **Guard:** `staff-scene-motion.test.ts`, `scene-model.test.mts` and the register
  screens of `qa/theme-package-fit`.
