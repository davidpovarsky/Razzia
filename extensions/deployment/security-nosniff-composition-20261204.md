# Single Nginx MIME security header — 4 December 2026

Baseline: 9d2305a03185da6b57f88655e72da5b9debb3606.

The release owner's actual isolated candidate qualification correctly rejected /.well-known/oauth-protected-resource: the MCP upstream already sent X-Content-Type-Options: nosniff and Nginx appended a second field. The immutable failed 9d candidate and its failure receipt are retained; production was not activated by that failed stage.

The server include now hides upstream X-Content-Type-Options fields before emitting its existing canonical nosniff field. This preserves the strongest supported MIME-sniffing protection and emits one field even for duplicate or invalid upstream values. CSP policy-list composition, the upstream no-referrer policy, OAuth X-Frame-Options: DENY, cache policy, canonical-only HSTS and inline MCP framing are unchanged. No application TypeScript, JavaScript, CSS, widget or native-host code changed.

## Validation

The real Nginx fixture derives metadata response headers from the current extensions/src/mcp-app/server/http.ts declaration, including upstream nosniff and no-referrer. It covers the seven release header cases: GET /, GET /index.html, GET of a fingerprinted JavaScript asset, GET /api/accounts/me (401), GET and HEAD /studio/oauth-consent, and GET /.well-known/oauth-protected-resource. The fixture proxies the consent and metadata paths to an isolated HTTP upstream.

The new exact-route case was run first against unchanged 9d Nginx source. Its only failure was the metadata response with ['nosniff', 'nosniff'], reproducing the actual release failure. With the additional proxy-hide directive, all 13 real Nginx cases pass, including all seven route subcases and a duplicate/invalid upstream MIME-header negative. The suite still exercises the exact consent TypeScript parser and checks stronger privacy/framing retention. Raw red and green receipts are retained; whitespace validation passed.

This is local real-Nginx verification with a source-derived HTTP contract fixture, not a claim that the full production application was qualified locally. The release owner must create a new candidate with a fresh current-live pin and rerun the unchanged strict actual-image/HTTP qualification. Do not weaken the single-header gate or overwrite the failed frozen candidate.
