# Consent-compatible Nginx header composition — 4 December 2026

Source baseline: 119aee5ff6d8566327b9438b642094d1575d8da1. This follow-up corrects a contract gap found while qualifying the header overlay. It has not been deployed by this lane.

The earlier server include appended CSP and Referrer-Policy fields after upstream values. Fetch combines duplicate fields with commas: the consent pages required an exact no-referrer value and their regular expression did not accept CSP policy-list boundaries. The appended default could also become the browser's effective referrer policy.

A new HTTP-scope map include retains the explicit upstream Referrer-Policy and adds the baseline CSP as a separate policy in one combined response field. The server hides the original proxy fields before emitting those composed values. A missing upstream policy still receives the original site defaults. Multiple upstream CSP policies are retained, and their intersection with the baseline remains enforced. There is no new default-src/script-src/frame-src or blanket framing restriction.

The shared consent parser now understands enforced CSP policy lists and only the first frame-ancestors directive within each policy. One policy containing only frame-ancestors 'none' suffices because policies intersect. A later duplicate directive in a permissive policy, 'none' mixed with another source, an absent directive, and substring matches are rejected. Both OAuth and native-save consent pages call this helper; their exact no-referrer and native-save no-store requirements remain unchanged.

## Validation

- Eleven real Nginx 1.24 integration cases passed, using the existing extracted binary without a service or package installation. Coverage includes GET and HEAD, one CSP/Referrer-Policy field, no-referrer retention, multiple upstream CSP fields, the exact TypeScript parser applied to the actual response, a permissive-policy negative, public/API/error/media paths, inline MCP compatibility and canonical-host-only HSTS.
- Eighteen focused Vitest parser cases passed.
- Focused lint and git diff whitespace checks passed.
- Full integrated web/host types and builds remain with the release owner.

## Required image contract

Install extensions/deployment/nginx-server.conf as /etc/nginx/tadazz/server.conf and extensions/deployment/nginx-security-http.conf as /etc/nginx/http.d/00-tadazz-security-headers.conf. The latter must be loaded at HTTP scope. Preserve the deployed /etc/nginx/http.d/default.conf, including its existing MCP routes. The normal Dockerfile now copies both files; an overlay release must also copy both explicitly.

Before activation, use the exact candidate image's nginx -t and verify both physical hashes, the preserved base default.conf hash and actual GET/HEAD consent response headers through Nginx. Existing authentication, payment, active-game, backup, rollback and private-data gates remain required.
