# Directory review plan

The exact five positive and three negative cases are packaged at openai/tadazz/plugin.json in https://github.com/davidpovarsky/tadazz-plugins, commit 549f7adf9d861533c91bf8fd839ec6d3ab236541. They have not yet been executed in the intended AI hosts. Record Passed, Failed, Blocked or Not run below using actual evidence.

| Case | Purpose                                          | Current status  |
| ---- | ------------------------------------------------ | --------------- |
| P1   | List templates/themes without mutation           | Not run in host |
| P2   | Create and read a five-question private draft    | Not run in host |
| P3   | Revision-safe title edit and undo                | Not run in host |
| P4   | Full-show preview for the exact current revision | Not run in host |
| P5   | Explicit save as a new private game              | Not run in host |
| N1   | Unsupported live-room control and real votes     | Not run in host |
| N2   | Unsupported purchase/payment                     | Not run in host |
| N3   | Other customers' unauthorized private data       | Not run in host |

Use the dedicated reviewer account provisioned by the release owner. Its password stays in the private credential store and secure review fields. The real first-party UI/OAuth and MCP SDK acceptance are now recorded in LIVE-ACCEPTANCE-20261129.md. All 25 tools were exercised with 24 successes and the documented legacy preview_game denial; this does not prove AI-host/model operation. Do not use the owner's personal account or unrelated customer data.

The fixtures/review-quiz.json file contains original sample questions and no participant data. A host may generate its own valid questions as the packaged prompt requests; validate counts, answer indexing, title and consistency with returned data rather than demanding a particular model wording.

## Rehearsal and recording

1. Open the intended host's Tadazz development connection with the dedicated reviewer account. Show the real Tadazz account/scopes consent step without exposing passwords or tokens.
2. Run P1 and P2. Keep the draft ID and current revision from actual tool results.
3. Run P3. Confirm that the original title and all five questions are restored.
4. Run P4. For the first preview, omit chapterId and let the server select its initial chapter. Reuse actual returned chapter identifiers for later selections; never derive or invent one. Use selectionVersion 3 and the advertised demo/spectator context.
5. Run P5. Verify returned quizId and studioUrl, returned revision equal to the reviewed draft revision, and savedRevision as the independent native game version; open the new private game in Tadazz. The active library-write consent is sufficient; do not invent a second approval page.
6. Include an unsupported live-voting request and its accurate explanation. Do not fabricate a tool result.
7. Stop recording, play back the full file, check readability and absence of secrets, and host it at an accessible owner-controlled URL. An unplayed file, a script or a screenshot is not a verified recording.

If the host cannot render the actual widget, mark P4 Blocked and resolve that integration problem before representing the interactive experience as demonstrated.

For Claude's MCP App carousel, capture three to five actual response states with their prompt text separately: initial quiz preview, edited preview, and saved-game confirmation when available. Use native cropped screenshots of the app response, at least 1000 pixels wide; do not use image generation to fabricate UI evidence.

## UI explanation for reviewers

The full-show MCP App displays the selected chapter of a private draft in a demo context. The reviewed production artifact pins its origin and allows connection/resource/base-URI access only to the deployment origin, https://tadazz.com; its frameDomains list is empty. Tadazz controls that origin and the quiz preview content. The preview does not create a live room, transmit real audience votes or change live scores.

## Claude connector listing text

Name: Tadazz Gameshow

One-liner: Create, edit and preview private quiz drafts, then save the reviewed version to your Tadazz account.

Description: Tadazz helps hosts and educators prepare interactive quiz shows from a conversation. Browse available templates and themes, create a private draft, review its questions, apply targeted edits and undo a supported edit. Preview the current revision when the content and host support it, then ask to save that exact revision as a new private game. Saving does not overwrite an existing game. Preview interactions are demonstrations and do not start live rooms or cast real votes. Export and package-authoring features depend on account permissions, content rights and service capabilities. A Tadazz account and an authorized OAuth connection are required. The integration exposes no purchase or payment-card tools.

Documentation: https://tadazz.com/?view=integrations
Privacy: https://tadazz.com/?view=privacy
Support: https://tadazz.com/?view=support and hello@tadazz.com
Company/operator from published terms: Golda Sterling trading as Tadazz
Company website: https://tadazz.com
Category preference: choose the portal's exact entertainment/education category where offered.
Source repository: https://github.com/davidpovarsky/tadazz-plugins
Plugin path: claude/tadazz
Endpoint: https://tadazz.com/mcp
Authentication: OAuth with Anthropic-held client credentials; client_secret_post, client ID tadazz-claude-public-20261129.
Callback: https://claude.ai/api/mcp/auth_callback

The raw client secret is entered only through the intended secure portal field. The API is Tadazz's own first-party API. The connector is for quiz content, not medical records; it exposes no financial transaction, advertising or AI media-generation tool. Complete each policy declaration from verified behavior and the actual portal wording. A platform's confirmation that every tool has been exercised cannot be checked merely because this plan exists.

## Official requirements

- https://developers.openai.com/plugins/deploy/submission
- https://developers.openai.com/plugins/build/auth
- https://claude.com/docs/connectors/building/submission
- https://claude.com/docs/connectors/building/authentication
- https://claude.com/docs/plugins/build

## Completed SDK evidence

See evidence/20261129/tool-coverage.json for the exact 25-tool mapping, and LIVE-ACCEPTANCE-20261129.md for preserved failures, rate-limit recovery, original save reconciliation and screenshot provenance. The three settled images show phases of the first original question at draft revision 3; the later current draft is revision 5 with identical original content. Intended-host cases above remain Not run.
