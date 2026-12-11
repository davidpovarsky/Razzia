# Tadazz AI Support – implementation candidate (not production)

Node 24. Run from this directory: `node --test *.test.mjs voice/*.test.mjs`
The runtime binds only to 127.0.0.1. All customer channels are disabled by default. No provider account or live delivery is assumed.
The native routes use existing paid commercial game licences, manager authentication, tenant scopes and Activity Intelligence. No game billing or participant telephony modifications.
Deployment templates are in deployment/. Voice is a separate Asterisk DID/context, fixed reviewed audio prompts, bounded speech transcription and no general conversation. Never include the support context in game call routing.
See docs/tadazz-ai-support/ACTIVATION.md for the rollout, operator/account prerequisites and unresolved acceptance gates. Existing provider tests are simulated; they are not live certification.
