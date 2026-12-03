# Security continuation: public headers and remaining contracts

## Source checkpoint

This follow-up is based on security continuation f4878481991c3532644722c3fab29958b849fc63, which follows b95ccf00108380d1002a588eef91687b1d7ff1b2 and deployed source 0136fadbadd1f9788335f1d2a1f0450516143418. It changes the Nginx source include and adds an isolated integration test. It does not change production services, container identities, keys, firewall rules, or customer data.

## Public response headers (SEC07)

Read-only public HEAD probes at 2026-12-03 22:14:50–51 UTC found no HSTS, Content-Security-Policy, X-Content-Type-Options, or Referrer-Policy on tadazz.com/ and tadazz.com/api/health. The separate www.tadazz.com/health response already supplied some headers; this is not evidence that the main app inherited them.

The include now sends nosniff, strict-origin-when-cross-origin, and the additive policy object-src 'none'; base-uri 'self'. HSTS is restricted to the exact canonical host tadazz.com, max-age 31536000, without includeSubDomains or preload. Locations that define cache headers repeat these defaults because Nginx does not inherit the server add_header directives into such locations.

The CSP intentionally has no default-src, script-src, frame-src, or frame-ancestors restriction. The actual application contains generated inline MCP widgets, payment resources, and cross-origin support chat. Existing route-specific OAuth and package-runtime CSP/framing headers remain additive. This baseline stops plugin objects and foreign base URLs; it does not establish comprehensive XSS prevention or remove the bearer token from localStorage.

### Verification

Eight real Nginx integration tests pass using nginx 1.24.0 from the signed Ubuntu package index, extracted into the test evidence directory without installing a package or changing any service. The suite renders the actual repository nginx configuration against isolated loopback upstreams and temporary media/web directories. Coverage includes:

- SPA shell/deep-link no-store and content-hashed asset cache inheritance.
- API, branding and mediated media responses, including 503 errors.
- Retention of stronger route-specific OAuth CSP and X-Frame-Options.
- Inline MCP widget/third-party framing compatibility.
- Exact-domain HSTS scope and inaccessible internal media aliases.

Command: NGINX_BINARY=/path/to/existing/nginx python3 extensions/deployment/test_security_headers.py -v

The final receipt is security-wave-evidence/nginx-security-headers-verified.log: 8 tests, 8 passed, 1.394 seconds. Two earlier fixture failures (Ubuntu temp-directory defaults, then one fixture proxy port substitution) were corrected and retained in the local evidence directory. No application behavior was changed to satisfy these fixtures.

Production release gates remain the exact candidate container's nginx -t and read-only probes through the actual HTTPS proxy after deployment. A local Nginx 1.24 result is not a claim that the candidate Alpine image was started.

## Browser and iframe boundary (SEC07 / SEC13)

The manager/player bearer session is intentionally persisted under localStorage key token by packages/web/src/lib/session.ts and sent explicitly through HTTP and Socket.IO. Moving it to an HttpOnly cookie would require coordinated session/CSRF/refresh and multi-device changes; deleting persistence alone is not equivalent protection.

TadazzMotionStage loads the fixed tracked /motion/tadazz-motion-runtime.html, not uploaded theme source. Its callers send scene state (text, counts, timing and image URLs) for the fixed Goldy kit. Dynamic text is written through textContent and images through img.src; observed innerHTML assignments contain constant markup or empty strings. Both directions of messaging require the exact frame/parent window and the application origin. It is trusted same-origin application code, not a security boundary against compromise of that bundled code. Its current same-origin permissions therefore retain the app's general same-origin XSS exposure.

Uploaded package JavaScript uses the separate extensions/src/server/packages/runtime-access.ts sandboxDocument path: CSP sandbox allow-scripts, script/style hashes, no network, frames, workers or media, and data-only image/font sources. The b95 checkpoint separately scopes room render authority to the exact pinned package/build/theme.

A real Chromium 148.0.7778.97 loopback experiment confirmed that changing the trusted Motion frame to opaque origin alone drops the HttpOnly SameSite=Lax media cookie: the same-origin control loaded its protected image, whereas allow-scripts alone returned 401 and denied localStorage. A future untrusted Motion design needs bounded media capabilities or parent-delivered media plus source/nonce-checked messaging before removing same-origin. No media-breaking sandbox change is included here.

Crisp already runs at the fixed cross-origin go.crisp.chat origin, mounts only after a click, and excludes sensitive/managed/embedded routes. An unsandboxed control and a proposed sandbox both loaded the provider HTML, scripts and styles with HTTP 200 in fresh Chromium contexts, but neither exposed an editable chat field within the bounded observation. Zero messages were sent. This does not establish full provider compatibility; the support component is unchanged pending a working baseline. The proposed sandbox excludes top navigation while retaining scripts, provider-origin storage, forms, popups, downloads and user-activated storage access.

## Root container identity (SEC09)

The current web Dockerfile and supervisor use root. The package-runtime image explicitly uses USER 0:0. Current package-runtime deployment uses a read-only filesystem, dropped capabilities, no-new-privileges, loopback publication, bounded memory/CPU/PIDs, a root-owned read-only store, and a derived secret file with mode 0600.

Both deployment contracts explicitly validate the current root identity. deploy-mcp-site.py validates the package runtime user and guards production/candidate web UID; deploy-package-runtime.py creates and validates the UID-0 container. Flipping USER alone would fail the deployment contract or make the secret/store/config inaccessible.

Remaining operational work: inspect actual UID/GID/ACL ownership on the authorized deployment host, stage a stable non-root UID and matching config/store/secret access, update the associated deploy guards together, validate read/write/rollback ownership, then deploy as one coordinated migration. No live chmod/chown or identity change was performed in this checkpoint.

## Socket.IO admission (SEC15)

Regular sockets use an explicit JWT handshake token; cookie-based managed sockets use a separate marker and strict same-origin checks. Managed authority is rechecked for packets and revocation. Originless polling fallback requires same-origin Fetch Metadata and the polling transport; an explicit wrong Origin is not overridden by metadata.

A blanket Origin requirement would change the explicit bearer/non-browser contract, and a small global or shared-IP connection budget would reject a legitimate 1,000-player audience behind one NAT. Existing managed HTTP/socket origin cases are exercised by the integration owner. Any additional work should target unauthenticated parsing, expensive admission and per-session/event fairness rather than silently shrinking licensed room capacity.

## Separate SIP source and outstanding gates (SEC10)

The actual later A&A source is 0ddde67487472ae2d45b3ed3f94009d72da1b1ef, not the audit's older 406b0e6 branch. Its IPv6 output deny list omits Asterisk while including adapter/FastAGI; this is a confirmed separate-source gap. A separately authorized isolated branch will carry the firewall regression fix. The FastAGI dialplan passes the existing shared token as an AGI argument; removing it without a matching authenticated protocol would break calls. Source changes, if justified, must preserve current credentials and fail closed.

This checkpoint is a partial security implementation with explicit operational gates. It is not completion evidence for the entire security audit, a live firewall change, credential rotation, a 1,000-player production load certification, or a production release.
