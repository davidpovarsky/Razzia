# Tadazz live support chat (Crisp)

The launcher is opt-in at build time and stays hidden unless both settings are valid. No new dependency or external request is required to render the launcher. The Crisp iframe is mounted only when the visitor opens the panel, and is removed on close and navigation. The provider URL receives only a public Website ID and a language; no account, game, participant, payment, or token fields are transmitted by the parent. Referrers are disabled. Existing support email remains available.

## Activate

1. Create or sign in to Tadazz's own Crisp workspace, select the free plan, invite support operators and configure the welcome message, workspace branding and notifications. Do not use another company's Website ID.
2. Copy Website ID from Crisp's workspace settings (this is a public client identifier, not an API secret).
3. Confirm the supplier/DPA, privacy notice and intended data retention before enabling; Crisp handles visitor chat content and may use its own storage. Update the approved privacy copy through the normal owner review path. Check site CSP permits framing go.crisp.chat without broadening any other policy.
4. Set VITE_TADAZZ_SUPPORT_CHAT_ENABLED=true and VITE_TADAZZ_CRISP_WEBSITE_ID=<Tadazz workspace UUID> in the approved site build environment. Rebuild using the current production release workflow. These are public build variables; do not commit live workspace configuration unnecessarily.
5. Verify on the marketing site, editor/Studio and host; check absence from player, projector, embedded, managed client, payment, OAuth and preview-only routes. Verify a real test message from a visitor arrives in the correct inbox, reply from an operator, and test mobile notifications and Safari iframe storage. The direct link and email are fallback options if embedded chat is blocked.
6. Rollback by setting the flag false (or removing the ID) and rebuilding the same release. No data migration required.

Provider instructions: https://docs.crisp.chat/guides/chatbox-sdks/web-sdk/ and https://help.crisp.chat/en/article/how-to-embed-the-crisp-chatbox-iframe-1yhe8ru/

Do not present an unconfigured workspace or fake inbox as working live chat. No paid AI, automation or premium features are enabled by this implementation.
