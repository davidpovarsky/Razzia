# Crisp Workspace Replacement & Rollback Runbook

## Change summary

Owner-approved replacement of the public Crisp Website ID embedded in the Tadazz web client (`extensions/src/site/web/shared/SupportChat.tsx`).

| Field                                       | Value                                                                                        |
| ------------------------------------------- | -------------------------------------------------------------------------------------------- |
| Previous Crisp Website ID                   | `f6d46852-8268-450a-b959-5b71f6a3db0d`                                                       |
| New Crisp Website ID                        | `1fd2a6d8-82de-4d91-a0aa-8fe14d51a81d`                                                       |
| New Crisp Workspace Identity                | `Tadazz` (`hello@tadazz.com`, `tadazz.com`)                                                  |
| Production Host                             | `tadazz-prod`                                                                                |
| Active Production Container                 | `tadazz`                                                                                     |
| Companion Container (Untouched)             | `tadazz-phone-gateway`                                                                       |
| Persistent Data Mount (Untouched)           | `/var/lib/tadazz-release-5312660/config:/app/config`                                         |
| Baseline / Rollback Git Commit              | `86a280bcf21c7a08e54f0461608cb2f4acc2a33c` (`release/tadazz-independent-e17-wave2-20261209`) |
| Baseline / Rollback Docker Image ID         | `sha256:ba766dac26ae2b524870c7828dad89ce261022ef2f786b21d61f5c4a3a715dd9`                    |
| Pre-Cutover Stopped Rollback Container      | `tadazz-pre-crisp-swap-<short-sha>`                                                          |
| Failed Candidate Container (if rolled back) | `tadazz-failed-crisp-swap-<short-sha>`                                                       |

## Preservation & non-destructive guarantees

- **Old Crisp workspace untouched:** Crisp workspace `f6d46852-8268-450a-b959-5b71f6a3db0d` and all of its historical conversations, contacts, transcripts, and operator settings remain completely preserved and untouched. No deletion, export mutation, or workspace teardown is performed.
- **No backend or customer data migration:** This change is web-bundle only (`/app/web`). Backend runtime, billing configuration, telephony (`tadazz-phone-gateway`), and persistent `/var/lib/tadazz-release-5312660/config` data are untouched.
- **AI support flag unchanged:** `VITE_TADAZZ_AI_SUPPORT_ENABLED` remains disabled (unset / OFF) in the production web build.
- **Override & route policy preserved:** `import.meta.env.VITE_TADAZZ_CRISP_WEBSITE_ID` build-time override and all route/context exclusions in `extensions/src/site/web/shared/support-chat-policy.ts` remain intact.

## Immediate production rollback (container swap on `tadazz-prod`)

Use this path when reverting a live cutover without rebuilding the web bundle. Never restore an older `/app/config` backup automatically during rollback so live customer writes are preserved.

1. Confirm the current `tadazz` container and the retained pre-cutover rollback container (`tadazz-pre-crisp-swap-<short-sha>`) whose image is `sha256:ba766dac26ae2b524870c7828dad89ce261022ef2f786b21d61f5c4a3a715dd9`:
   ```bash
   docker ps -a --filter name=^/tadazz --format 'table {{.Names}}	{{.Image}}	{{.Status}}'
   docker inspect --format '{{.Name}} {{.Image}}' tadazz tadazz-pre-crisp-swap-<short-sha>
   ```
2. Stop the candidate `tadazz` container and rename it aside for forensic inspection:
   ```bash
   docker stop -t 20 tadazz
   docker rename tadazz tadazz-failed-crisp-swap-<short-sha>
   ```
3. Restore and start the retained baseline rollback container:
   ```bash
   docker rename tadazz-pre-crisp-swap-<short-sha> tadazz
   docker start tadazz
   ```
4. If the stopped rollback container was already cleaned up, recreate `tadazz` directly from the exact baseline image `sha256:ba766dac26ae2b524870c7828dad89ce261022ef2f786b21d61f5c4a3a715dd9` using the inspected production environment variables, port bindings, network settings, and exact mount `/var/lib/tadazz-release-5312660/config:/app/config`.

## Source / build-time rollback (rebuilding web bundle)

If rolling back via a new web bundle build instead of container swap:

1. Either revert the commit updating `extensions/src/site/web/shared/SupportChat.tsx`, or rebuild with an explicit public Vite override:
   - Revert to old workspace: `VITE_TADAZZ_CRISP_WEBSITE_ID=f6d46852-8268-450a-b959-5b71f6a3db0d`
   - Or disable chat launcher entirely: `VITE_TADAZZ_SUPPORT_CHAT_ENABLED=false`
2. Build with the canonical production script:
   ```bash
   node extensions/deployment/build-production-site.mjs
   ```
3. Verify the built `packages/web/dist/assets/*.js` reflects the intended rollback state (`f6d46852-8268-450a-b959-5b71f6a3db0d` or chat disabled) and deploy via the standard web-only release workflow.

## Post-rollback verification

1. Confirm live health and unchanged auth/billing state:
   ```bash
   curl -fsS http://127.0.0.1:3000/api/health
   curl -fsS https://tadazz.com/api/health
   curl -fsS https://tadazz.com/api/auth/mode
   curl -fsS https://tadazz.com/api/billing/config
   ```
2. Confirm running container image matches `sha256:ba766dac26ae2b524870c7828dad89ce261022ef2f786b21d61f5c4a3a715dd9` and `/app/web/assets/` serves `f6d46852-8268-450a-b959-5b71f6a3db0d` (zero occurrences of `1fd2a6d8-82de-4d91-a0aa-8fe14d51a81d`).
3. Open `https://tadazz.com/` in a clean browser context, click **Support**, and confirm the iframe loads `https://go.crisp.chat/chat/embed/?website_id=f6d46852-8268-450a-b959-5b71f6a3db0d&locale=en`.
