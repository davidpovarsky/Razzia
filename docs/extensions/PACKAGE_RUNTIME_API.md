# Portable package API v1

Private workspace API; no marketplace endpoint. Existing `/api/themes`, compiled
renderers and JSON/XLSX import remain. The two switches
`TADAZZ_PACKAGE_INSTALLER_ENABLED` and `TADAZZ_PACKAGE_RUNTIME_ENABLED` default to
OFF. Installer additionally requires account mode (or the explicitly marked
disposable remote QA environment). Code uploads require the runtime switch too.
No production environment is changed by this implementation.

## Authentication and transport

Every management endpoint requires an existing verified manager Bearer session.
Tenant is the session subject. Optional `X-Tadazz-Workspace` must match the
server's assigned workspace grants; it never grants access by itself. Optional reviewers
use their own session and an assigned owner workspace. Never put account tokens
in URLs, archives, source, screenshots or logs. Binary uploads are ZIP bytes,
not base64 JSON, with a maximum compressed request of 180 MB. Manager operations
are limited to 30 writes and 180 reads per account per minute. Decoder/builder
resources are bounded independently; private expanded inventory quota is 1 GB
and 100 package versions per tenant.

| Method / path under `/api/packages`              | Body / result                                                                                                                                                        |
| ------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| GET `/capabilities`                              | `{installer:true,runtime:boolean}`; 404 while OFF                                                                                                                    |
| POST `/preflight`                                | `.tadazz` bytes → manifest, contents, source digest, assets, bytes, review/build requirements; no writes                                                             |
| POST `/uploads`                                  | bytes + `Idempotency-Key` (8–128 alphanumeric/underscore/hyphen) → receipt, 201                                                                                      |
| GET `/uploads/:upload`                           | receipt, current phase/revision, exact source/build digest, independent review status, imported game IDs; accepts completed worker receipt                           |
| POST `/uploads/:upload/build`                    | queues exact source for isolated decoder/compiler; 202; retry allowed from `failed`                                                                                  |
| POST `/uploads/:upload/approval`                 | strict review receipt below; reviewer grant, every contributor excluded from self-review                                                                             |
| POST `/uploads/:upload/install`                  | `{expectedRevision:positiveInteger,selected:contentId[]}`; atomic private install, 201; exact validated source/build required; no manual review for private installs |
| GET `/`                                          | account-scoped versions/status/game IDs                                                                                                                              |
| POST `/uploads/:upload/rollback`                 | select a previously installed immutable version for future catalog choices; active room pins remain                                                                  |
| POST `/uploads/:upload/export`                   | original portable source archive, only if all rights permit export                                                                                                   |
| POST `/uploads/:upload/games/:quizId/export`     | current saved game as a new data-only portable pack, with original permitted assets; roster excluded; foreign/new unlicensed assets fail explicitly                  |
| DELETE `/uploads/:upload`                        | delete an idle draft; 204. Installed versions are retained, 409, because games/history/rooms can reference them                                                      |
| GET `/runtime/:sourceDigest/:themeId?roomId=...` | management preview or public room-authorized read-only render capability; see below                                                                                  |

Successful private installation is the package lane's publication boundary. It
does not grant platform/marketplace publication. Existing platform publication
continues to require the old separate platform grant and trusted-build lane.
There is no API that converts a private author into a platform publisher.

## Review and revisions

```json
{
  "revision": 2,
  "sourceDigest": "64 lowercase SHA256 hex characters of the actual archive",
  "buildDigest": "64 lowercase SHA256 hex characters of the checked bundle",
  "qaEvidenceSha256": "64 lowercase SHA256 hex characters of the real evidence",
  "rightsReviewed": true,
  "contentReviewed": true,
  "accessibilityReviewed": true,
  "performanceReviewed": true
}
```

The strings above describe fields; they are not valid receipts. All live hashes
must be real digest values. The author and reviewer must differ. Grants come
from existing `TADAZZ_THEME_WORKSPACE_GRANTS`, not from payloads. Approval binds
exact revision/source/build/evidence using a domain-separated server HMAC.
Source versions are immutable. Correct source via a new version or delete an
uninstalled failed draft and upload anew; failed decoder/build jobs can retry
the same source. Build completion advances revision and invalidates stale
receipts. Since 20 November 2026, private installation of games and themes
requires successful validation and decoding/building, but no separate human
review. A valid private installation may keep `reviewed: false`; optional review
metadata is never fabricated or inferred from installation.

Phases: `validated → building → preview-ready → installed`, or `failed`.
`installing` is a private write-ahead state recovered before application traffic.
Review readiness is a separate signed property, never inferred from phase or a
claimed client digest. Demo/other contents can be deselected; selected games must
include their bundled theme dependency. Installing a previously installed upload
is idempotent only for the exact revision and selected content IDs, and returns
the same installed game IDs. Selection metadata is stored atomically. Older
installed versions remain playable; their completed durable request outcomes
remain replayable. A new install request cannot guess an older unrecorded selection.

## Runtime and renderer contract

Only a configured separate origin receives executable artifacts. It mounts the
read-only `/render` and `/health` service, with no account/game/private APIs.
Five-minute capability URLs bind tenant, upload, source and exact build digest.
They authorize only that immutable presentation content, never account actions.
The dedicated origin never receives application auth/session tokens or cookies.
Use a different registrable domain in a deployment; QA uses localhost versus
127.0.0.1. The manager can preview only assigned workspaces. Public room access
uses the existing unguessable live-room model and additionally verifies that the
room references this exact package's immutable assets.

The iframe is opaque-origin `sandbox="allow-scripts"` without same-origin,
navigation, popups, forms or autoplay permissions. Exact script/style hashes,
data-only images/fonts and `connect-src/media-src/worker-src 'none'` apply.
The parent adds a restrictive frame-src policy so child self-navigation cannot
escape to an unrelated origin. Dedicated hosting must retain these headers.

Bridge messages use strict Zod contracts from `core/packages/protocol.ts`:
version, random 256-bit channel, room/question IDs, role, epoch and monotonically
increasing sequence. Window/source and opaque origin are checked before schema
validation. Invalid/stale/replayed/cross-room/cross-role messages fail closed;
message processing is limited to 30/second. Public state is an explicit
projection, not arbitrary extras: scene, text/options, revealed results,
public standings, own result, authoritative deadline/server time, locale and
motion preference. Account IDs, JWTs, phones, contacts, private API endpoints,
manager credentials and pre-reveal solutions never cross the bridge.

`ANSWER_INTENT` reaches the existing server-authorized answer route; it cannot
advance games, score, change timers, pause or manage participants. The existing
AudioCuePlayer owns music and events. Player answer-selection audio can be
requested once per event identity; core-driven timers/results are never
triggered by uploaded code. Errors, load failures and five-second missing
heartbeats fall back to the compiled stage while retaining game state. Browser
isolation does not provide a hard CPU/GPU scheduling quota; performance review
and device testing remain required.

## Shared presentation SDK

Executable themes import from `@tadazz/theme-sdk`. The platform bundles this
module with the immutable package build. It supplies behavior through semantic
components and hooks; the theme supplies its CSS, artwork and layout. Installing
an external theme does not select a different game engine or a separate Studio
editing model.

The archive manifest, `sandbox.runtimeApi` and message envelope retain version

1. The current SDK separately advertises `snapshotMetadataVersion: 3`. The host
   sends the additional public fields only after negotiation. Existing immutable
   packages keep their original SDK and validated contract; rebuilding a new
   package version picks up the current SDK. Never rewrite an installed build to
   upgrade it.

### Components and hooks

All components accept the normal HTML props for their rendered element unless a
specific prop is documented below. Theme CSS remains in control of layout,
colors, borders and typography. The SDK supplies Studio markers, state,
accessibility labels, shared motion and input rules.

| Export                                                                 | Contract                                                                                                                                                                                                  |
| ---------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ThemeStage({background?})`                                            | Stage container with locale, text direction, phase, pause and reduced-motion attributes. It paints the shared resolved backdrop by default; `background={false}` opts into a custom background placement. |
| `ThemeBackground`                                                      | The same resolved backdrop for an explicit custom position inside a theme.                                                                                                                                |
| `QuestionTitle`                                                        | Heading tied to the `title` Studio element and question entrance. Defaults to `snapshot.question`; children can provide a scene title.                                                                    |
| `AnswerCard({answerId})`                                               | Display answer surface tied to the exact public answer ID, shared entrance, correctness state and Studio answer element.                                                                                  |
| `AnswerBadge({answerId})`                                              | Badge with its own entrance/Studio marker; default text is the answer's one-based position.                                                                                                               |
| `AnswerContent({answerId})`                                            | Answer text/image according to the authored text, image or combined display mode. Custom children retain the semantic content marker.                                                                     |
| `AnswerButton({answerId})`                                             | Player choice control. It maintains the shared single/multiple selection, honors voting/pause/lock state and supplies pressed/disabled semantics.                                                         |
| `SubmitButton`                                                         | Submits the current shared choice selection through the existing answer route. It is disabled until a choice can be submitted.                                                                            |
| `EstimationInput`                                                      | Numeric or slider input using the published minimum, maximum and step. The caller controls the entered value and submits with `submitEstimation(value)`.                                                  |
| `Timer({format?})`                                                     | Formats the host's remaining time; it does not start another countdown.                                                                                                                                   |
| `ResultMeter({answerId})`                                              | Accessible percentage readout from the public reveal state.                                                                                                                                               |
| `ResultFill({answerId})`                                               | Full-card percentage fill. Use a positioned parent; theme CSS can set `--tadazz-result-color` and `--tadazz-result-opacity`.                                                                              |
| `Leaderboard`                                                          | Public ordered standings. An optional child function `(leader, index) => ReactNode` customizes each row.                                                                                                  |
| `RoomJoin({showQR?, qrSize?})`                                         | Localized public joining details and an actual QR code for the permitted join URL.                                                                                                                        |
| `StoryTieChoices`                                                      | Presents public story tie candidates and the permitted manager resolution action. The default buttons use the authenticated host callback; optional children customize each candidate.                    |
| `ThemeMedia({mediaKey?, assetId?})`                                    | Places the trusted media player in the theme's layout. With no key it uses the primary media; a key or asset ID selects an admitted named slot. Give the container a real size.                           |
| `ThemeQuestionDecoration`                                              | Shared question decoration, including a trusted Lottie slot where selected.                                                                                                                               |
| `ThemeElement({elementId, image?})`                                    | Applies the declared custom element's Studio markers and optional bound image. IDs use `theme:...`.                                                                                                       |
| `ThemeDecorations`                                                     | Renders the declared positioned image decorations for the active slot and role.                                                                                                                           |
| `ThemeMotion({preset, durationMs?, delayMs?, motionKey?, elapsedMs?})` | Applies a shared stage entrance to its children with host clock/pause/reduced-motion behavior.                                                                                                            |
| `themeControlLabels(locale)`                                           | Localized native control labels for a custom layout.                                                                                                                                                      |
| `useThemeSDK()` / `useThemeSnapshot()`                                 | Read the current SDK or public snapshot in nested components.                                                                                                                                             |
| `useAnswerSelection()`                                                 | Returns `selected`, `canSubmit`, `toggle(id)`, `clear()` and `submit()` for a custom player layout.                                                                                                       |
| `useThemeElement(id)`                                                  | Returns the admitted declaration, bounded style, resolved image and semantic attributes for a custom element. Spread `attributes` onto the actual visible element.                                        |
| `useThemeAnimation(ref, snapshot, preset, options?)`                   | Applies a shared stage entrance to existing markup. Options are `durationMs`, `delayMs`, `key` and `elapsedMs`.                                                                                           |

`ThemeSDK` exposes `snapshot`, `asset(id)`, `submitAnswer(optionIds)`,
`submitEstimation(value)`, `openJoinLink()`, `resolveStoryTie(candidateIndex)`
and `requestAudioCue(cueId)`. `asset` resolves an
inventoried embedded package asset; it does not grant arbitrary file or URL
access. Player intents are checked by the SDK, authenticated host and original
server input owner. A custom `onClick` on an input component replaces that
component's default click handler; use the shared selection hook if customizing
that behavior. `openJoinLink()` requests the current admitted joining URL through
its host; it cannot choose an arbitrary destination or open a popup directly
from the isolated frame. `resolveStoryTie` accepts a candidate array offset only
when the live manager snapshot grants `canResolveStoryTie`; the host maps it to
the native tie resolver. Preview and player frames cannot resolve ties.

A small choice layout can use the engine without adopting a platform design:

```tsx
import {
  ThemeStage,
  QuestionTitle,
  AnswerCard,
  AnswerBadge,
  AnswerContent,
  AnswerButton,
  SubmitButton,
  ResultFill,
  ResultMeter,
  Timer,
  type ThemeSDK,
} from "@tadazz/theme-sdk"
import "./style.css"

export default function Stage({ snapshot }: ThemeSDK) {
  const voting = snapshot.role === "player" && snapshot.phase === "voting"
  return (
    <ThemeStage className="my-stage">
      <QuestionTitle />
      <div className="my-answers" data-studio-element="answers">
        {snapshot.answers.map((answer) =>
          voting ? (
            <AnswerButton
              key={answer.id}
              answerId={answer.id}
              className="my-card"
            />
          ) : (
            <AnswerCard
              key={answer.id}
              answerId={answer.id}
              className="my-card"
            >
              <AnswerBadge answerId={answer.id} />
              <AnswerContent answerId={answer.id} />
              <ResultFill answerId={answer.id} />
              <ResultMeter answerId={answer.id} />
            </AnswerCard>
          ),
        )}
      </div>
      {voting && <SubmitButton />}
      <Timer />
    </ThemeStage>
  )
}
```

Set `.my-card { position: relative; }` for the result fill, then design the
stage/cards with ordinary CSS. The generated portable starter adds numeric
input, joining, admitted media, declared artwork and the other scene content.
Its source is generated by
[`package-theme-source.ts`](../../extensions/src/testkit/package-theme-source.ts).

### Answer entrances and animation ownership

`ANSWER_ENTRANCE_LIBRARY` contains the shared names and descriptions;
`ANSWER_ENTRANCE_PRESETS` contains the accepted values. Set a theme default with
`defaultAnswerEntrance`, or choose `selection.overrides.answerEntrance` in
Studio/Theme Builder. Global, role and per-card overrides use the same resolver
as compiled themes.

| Preset          | Behavior                                                                                |
| --------------- | --------------------------------------------------------------------------------------- |
| `cascade-drop`  | Cards arrive from different directions in sequence and settle into their own positions. |
| `magnetic-flip` | Cards turn into view one after another and settle into the layout.                      |
| `snap-build`    | Each card assembles in stages, with the card, content and badge following one another.  |
| `native`        | Uses the theme's normal answer entrance and any selected standard stage animation.      |

The SDK automatically animates `AnswerCard`/`AnswerButton` and their semantic
parts. A theme that already owns its markup may add the equivalent markers:
`data-tadazz-answer={answer.id}` on each card, `data-tadazz-answer-badge` on its
badge and `data-tadazz-answer-content` on its content. Keep these elements inside
the SDK-mounted tree. Do not start a second entrance effect on the same elements.

`presentation.answerEntranceKey` identifies the visible answer sequence;
`presentation.answerEntranceElapsedMs` supplies its elapsed time. Heartbeats,
clock snapshots, pause/resume and reconnects do not restart an already painted
entrance. Late admission settles at the current position. Reduced motion settles
immediately, and player controls remain immediately available. Standard question,
answer, badge and results entrances come from `presentation.stageAnimations`;
`STAGE_ANIMATION_PRESETS` lists the shared presets for custom placements.

### Public content across game and scene types

Use the snapshot fields appropriate to the current role and phase. Optional
fields are absent when their content is unavailable or has not been revealed.
This is the same public projection used for preview and live play.

| Content                           | Public fields                                                                                                                                                                                                            |
| --------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Single and multiple choice        | `questionType`, `question`, `questionNote`, `answers`, `canAnswer`; answer fields include admitted artwork, display mode, alt text and image treatment.                                                                  |
| Numeric estimation                | `estimation` with `min`, `max`, `step`, `inputMode`; revealed statistics in `estimationResult`. Send a finite in-range value with `submitEstimation`.                                                                    |
| Main media and overlays           | `media` and `mediaSlots` describe admitted image/video/audio/Lottie slots by key, type and fit. Use `ThemeMedia`; source URLs and playback authority stay with the host.                                                 |
| Interlude, title and timed scenes | `cardKind`, `cardTitle`, `scene` with subtitle, description, timing, layout, preset and recap items; `phaseElapsedMs` and `remainingMs` come from the host clock.                                                        |
| Answer recap                      | `answerRecap` contains public completed questions, winning/correct options where revealed, counts, percentages, badges and paging settings.                                                                              |
| Full show scenes                  | `fullShow` carries public winners/contestants, admitted event artwork, resolved selections, connected tables, representatives, seating and round/group state where applicable.                                           |
| Lobby                             | `lobby`, permitted joining fields, `lobbyInstructions` and the permitted public `roster`.                                                                                                                                |
| Team/final/personal views         | `teams`, `leaders`, `finalLeaderboard`, `personalResult`, `personalSummary` and `summary`.                                                                                                                               |
| Appearance                        | `presentation` contains resolved design tokens/palette, active slot variant, shared entrances, background fit/treatment, editable-element policy and bounded element overrides. Images are admitted embedded image data. |

A theme can implement every declared phase with its own design, including
numeric questions and questions with video/audio. `sandbox.slots[phase] =
"classic"` remains an explicit author choice to reuse the compiled stage for
that phase. Trusted media is composed into the theme's reported slot rather
than replacing its question or scene. The host still controls playback,
completion, timing and audio. A slot report only changes the position of an
already admitted media item; it cannot load another asset.

### Studio and Theme Builder

Installed theme versions appear in the same Theme Builder family selector and
Studio theme catalogue as built-ins. Each selection is an exact `id@version`.
Shared answer entrances, visual slots, audio events, per-card/role overrides,
editable elements, history, save, publish and restore use the existing document
and composition paths.

An external builder document contains `themeDefinition`, a snapshot of that
exact installed definition for local authoring. It is covered by the document
digest. Publication compares the snapshot with the current workspace's installed
immutable definition and pins the actual runtime build digest. The snapshot
cannot register code, replace a built-in definition, install a package or make
another workspace's theme available. Published compositions retain their exact
source/build identity when reopened or used by a game.

Custom editable elements are declared in the theme's `editableElements`. Give
each a stable `theme:` ID, localized label and explicit allowed properties. Use
`ThemeElement` or spread `useThemeElement(id).attributes` onto custom markup.
Declared placement can add an admitted image decoration to specified slots and
roles. Studio applies the same bounded style properties and locked policy to
compiled and executable themes; a draft cannot widen the base declaration's
allowed properties.

In the authoring canvas, semantic elements support selection, outlines, hover,
inline content editing and local design reset through the SDK bridge. Bounded
`ELEMENT_SELECT` messages are enabled only by the Studio editing context. Live
rooms and ordinary playback do not accept editing messages. Package code has no
save or content-write authority; the parent Studio editor owns history and
validated content changes.

The authenticated builder catalogue is
`GET /api/themes/builder/:tenantId/catalog`. Local preview of another installed
theme uses `POST /api/extensions/preview/quizzes/:id/theme` with `{id, version}`.
It resolves the current account's source, admitted media and immutable runtime
context without saving or changing the game. Account/revision checks and runtime
ticket renewal continue through playback and subsequent authoring changes.

## Errors and storage

400 malformed requests/idempotency/selection; 401 missing or invalid manager
session; 403 unauthorized grant/review/export rights/capability; 404 OFF, foreign
or missing upload; 409 immutable version/revision/review/dependency/reference
conflict; 413 byte/quota limit; 422 invalid manifest/archive/hash/media/source;
429 request limit with Retry-After. Errors expose stable `PACKAGE_*` codes,
never stack traces, secrets or arbitrary uploaded source. Network errors can
retry an upload with the same key and bytes; different bytes with that key get 409. An exact version collision gets 409.

SQLite holds metadata, review, active versions, audit and write-ahead targets.
Archives, per-tenant SHA256 objects and immutable build artifacts are separate
files. Objects are deduplicated only inside the tenant. All new game/question/
timeline identities come through existing composite import. Staging validates
all data before the synchronous commit section; pending target paths are
recorded first. Crash recovery removes only those fresh UUID targets and
returns the upload to preview-ready. Referenced installed versions/assets have
no automatic destructive garbage collection. Back up DB/WAL and object/build
directories consistently; restore them together.

## Explicit fallbacks and operational limits

GET `/uploads/:upload/preview/:themeId` returns a validated declarative definition
only after decoder/build readiness. It issues a five-minute HttpOnly media-only
capability bound to exact source/build/tenant; it never replaces an account
session. The preview uses the admitted theme renderer with those assets. Assigned
reviewers can open `packageWorkspace=ASSIGNED_TENANT` alongside `packageUpload`;
the server validates the grant independently of that query/header. Multiple
themes in one package have an explicit preview selector.

The 1 GB expanded/100-version logical quota is supplemented by a 2 GB physical
tenant-store limit and 200,000-file ceiling, including retained/orphaned files.
Draft deletion reclaims its archive/job and unshared build and clears its replay
key, permitting an intentional retry. Objects remain conservative retained data;
they still count toward physical quota. Installed/history/reference-bearing
versions remain protected. Decode-approved objects are staged privately before
preview readiness and become ordinary account/room media only on installation.

Installation also accepts optional `useClassicWhenThemeSkipped: true`. This is
the user's explicit choice to replace a skipped bundled theme dependency with
Classic; without it, missing selected dependencies fail with 409. It never
silently rewrites an unsupported saved theme. The catalog/versions UI is the
existing manager Quizz tab's package panel; authenticated deep links use
`/manager/config?packageUpload=UPLOAD_ID` and the same sandbox preview.

At most two upload/preflight bodies are admitted concurrently per application
process; excess requests receive 429 `PACKAGE_IMPORT_BUSY` and Retry-After.
Media decoders validate actual images/audio/video, and FreeType opens WOFF2 in
the networkless resource-limited worker. Bounded Lottie validation is reused.
The renderer accepts React style attributes; executable script/style blocks
remain hash-bound. Scene/question video, Lottie and core audio remain composed by the
trusted foreground owner outside the iframe, positioned by `ThemeMedia` slots.
Numeric questions use the same bounded native input path through the SDK. The bootstrap is retried until authenticated READY;
missing handshake/heartbeat still triggers the five-second fallback deadline.

Generated machine-readable contracts are shipped with the examples as
`package-manifest.schema.json` and `package-runtime.schema.json`. Review uses
`packageReviewSchema`, and install input is the strict Zod object beside the
route. These contracts and the endpoint table describe the package API v1 and its negotiated snapshot metadata;
the broader endpoint names in the original plan were illustrative.
