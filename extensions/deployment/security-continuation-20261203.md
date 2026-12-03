# Security continuation checkpoint — 2026-12-03

Related Asana tasks: 1221115699680659 (implementation), 1221114844485916 (audit).

## Source and ownership

This checkpoint adopts and reviews the existing unpublished account, runtime,
media/pilot and review-isolation changes on deployed source
0136fadbadd1f9788335f1d2a1f0450516143418. The old security worktrees remain
untouched. The security continuation branch owns this checkpoint; release
integration and deployment are separate evidence gates.

No credentials were rotated, revoked or printed. No live infrastructure,
production account records, client codes, rosters or billing data were changed.

## Behavior

- Account rate counters and verification-code attempts update atomically.
  Competing registrations preserve the winning credentials. Password reset
  consumes the verified code transactionally, revokes existing browser and
  managed sessions, and permits mailbox-verified recovery of an unfinished
  registration. Account/login responses are not cached.
- The legacy manager login uses a bounded trusted-peer guess budget and
  constant-size digest comparison. Player joins and room capacity are unaffected.
- Runtime capabilities distinguish whole-package author preview from a selected
  room theme. Shared projector URLs retain the documented UUID capability;
  locked rooms do not lose their intentional projector share. Sibling themes
  and unrelated package media are not authorized by the selected theme.
  Checking a six-digit join code does not issue a media cookie; a successful
  player join and authorized room access still do.
- Active rooms receive unique cryptographically selected decimal invite codes,
  including leading zeroes, without collision retry loops.
- Media reads validate an opened regular file and refuse final-component links.
  Uploads create files exclusively. Lottie handling uses unique names, exclusive
  writes, a bounded request and regular-file read/delete checks. Existing
  durable delete/recovery behavior is unchanged.
- Pilot backend authentication precedes body parsing and uses a small body
  boundary. An optional separate internal secret supports future explicit
  configuration; the existing credential remains the compatible fallback.
- Review processes remove inherited application/provider/proxy authority before
  importing the app. Fetch guards reject provider/production destinations and
  remote writes, including redirected requests, while retaining own-origin
  operations and public artwork reads. This is application transport isolation,
  not a kernel-level network sandbox.

## Corrected audit assumption

The old unpublished billing patch required a primary provider named Stripe.
The actual configuration accepts Paddle or Creem as the primary provider and
adds an optional compatible Stripe service. Applying that patch would disable
legitimate Stripe webhooks. It was excluded. The deployed billing routes are
unchanged, and regression coverage now exercises the real primary/optional
provider combinations and disabled billing.

## Verification receipts

The evidence directory in the isolated worktree retains every original result:

- First socket run: 69/93 passed, 24 failed. Twenty-three failures were caused by
  the sparse checkout omitting the exact bundled example image; one expected a
  media cookie from code checking, which this security change intentionally
  removes. Neither failure was hidden or reclassified as a passing run.
- The exact 20,139-byte example fixture was materialized from Git and its SHA256
  matched 796dfd8f3dcc5dff7a1f596c01d2eaf62a7c41b5b118f3286fcce9aad0a1e65f.
- The invalidated socket subset passed 34/34, including a stronger assertion
  that code checking has no cookie and a successful join does. Together with
  61 unaffected passing cases, the checkpoint has 95 distinct passing socket
  cases. The old four-case misleading billing test was replaced by six cases.
- Regular-file and Lottie security: 4/4.
- Review isolation: 8/8, including both actual launcher environment functions,
  forbidden redirects, cross-origin credential stripping and retained 307 body.
- Pilot gateway: persistent three-call consecutive-question regression passed.
- Targeted formatting and Git whitespace validation were performed. An initial
  lint/type pass found test typing issues and unrelated pre-existing review
  launcher lint debt. Source and test corrections are retained; final static
  receipts accompany the handoff. Socket TypeScript validation passed. The 12
  new security source/test files pass the configured lint rules. The 15 changed
  runtime/invite/billing cases, four file-safety cases and eight review-isolation
  cases passed again after the type/lint corrections.

Tests used isolated synthetic state and dependency links backed by the identical
lockfile. No package installation or full production build was performed here.

## Remaining gates and scope

This checkpoint does not close the entire security audit. The next bounded
application follow-up is account JSON admission and removal of cross-user
global abuse budgets, with tests that preserve legitimate player capacity.
Package import admission, remaining JSON request boundaries, operational
headers/container/SIP findings, live review smoke and production verification
must be assessed against current deployment evidence. No unverified broad
security-complete claim is made.

## Authentication envelope follow-up

A separate follow-up adds a 16 KiB request envelope before parsing on account and
authentication routes. This bounds credential/token allocation while preserving
normal registration, login, recovery, logout and OAuth callback behavior.

The focused acceptance run passed 25/25: 13 new envelope/capacity cases, five
existing real account-isolation cases, and seven existing Google/Apple route
cases. Tests cover both declared and streamed oversized bodies, the exact byte
boundary, no credential/provider work before rejection, 1000 distinct player
sessions despite exhausted owner budgets, and valid token refresh. Socket
TypeScript validation and targeted lint pass.

The proposed replacement of global counters with peer-only counters was not
adopted. Independent peers at the original values would remove the existing
aggregate credential-work abuse bound, which is not equivalent protection. The
registration, login and social-start counters remain unchanged. Fair per-peer
admission with measured aggregate CPU/provider protection remains an explicit
SEC-06 follow-up; this patch adds no account/player count or storage quota.
