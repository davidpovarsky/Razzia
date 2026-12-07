# Reviewed CI contract migrations

## Studio geometry: approved product behavior

The source of authority is [Studio V5, item 7](https://app.asana.com/0/1219846276680200/1221110857236226). The original instruction was approved on 2 December 2026 at 22:42 Israel time. It removes stage-position authoring through drag, arrow keys, fields and shortcuts. Existing saved geometry remains intact. Selection, text/style editing and timeline ordering remain available.

The original task and discussion are preserved in `evidence/studio-v5-original-authority.json`, with their hash pinned in `packages/e2e/ci-case-routing.json`. This source predates the Quality Lab correction.

One logical UI case has a reviewed title and expectation migration:

| Original case title                                                                        | Approved replacement                                                                     |
| ------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------- |
| native overlay and timeline buttons preserve keyboard positioning, pointer drag and saving | native overlays preserve saved geometry while allowing selection, style edits and saving |

The case still executes in Chromium and WebKit. Generic discovery remains 153 cases and the UI lane remains 22 executions. No skipped, failed or missing old outcome becomes a pass through this migration. The original 19-pass/3-fail full UI run remains historical evidence, separately from the later focused repairs.

The repaired case seeds a saved position and rotation, checks that unavailable position controls stay absent, edits permitted label/style fields, and verifies the actual server's saved data after full reload. A residual Reset control was a real product defect: it persisted center coordinates and zero rotation. Restoring that control in an isolated build makes the case fail.

## Identity protection

`ci-original-case-identities.json` retains the exact 153 original file/title identities from published commit `c22fb9d1f0b300e5a6589aef082e78d39eb84cba`. Its bytes are hash-pinned. The router permits only an explicit migration whose old and new identities are unique, with an approval time, reason, original Asana reference and verified authority artifact. Removing a case, silently renaming one, duplicating a migration or omitting authority fails the validator.

This mechanism does not authorize changing a product expectation merely to make a test pass. Further changes require their own independently reviewed original requirement.

## Compiler coverage correction

`packages/web/tsconfig.json` is an umbrella with `files: []` and references. Running `tsc -p` against that file alone is not proof that referenced app/node sources were checked. Existing receipts for that command remain unchanged but their scope is limited accordingly.

The mandatory workflow job now explicitly compiles `packages/web/tsconfig.app.json`, `packages/web/tsconfig.node.json`, `packages/socket/tsconfig.json` and `extensions/tsconfig.json`. Every command, exit code, actual toolchain and original compiler log is uploaded. Local native-locale verification at `9fa84ff1` independently checked the app, node and extension leaves; this is separate from a future complete CI candidate.

## Enforcement remains a separate requirement

Adding required workflow jobs does not activate branch protection. The authenticated repository observation currently reports an unprotected integration branch and no rulesets. The connector cannot administer branch protection; a subsequently verified existing owner CLI session provides an authorized administrative route. See `required-checks-policy.md` for the concrete proposed policy and its unapplied status.
