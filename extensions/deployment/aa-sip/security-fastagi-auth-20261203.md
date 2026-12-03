# FastAGI authentication follow-up

Base: 273edbf0d1a1285507f00de9b3a0f42576c5547f on the isolated A&A branch. This source change is separate from the web release.

## Behavior and evidence

The rendered FastAGI application receives only its fixed loopback URL. It no longer interpolates the shared secret into dialplan application arguments, which can appear in channel displays or execution logging.

Before opening the adapter or answering, the gateway requests the existing Asterisk process credential with GET FULL VARIABLE. It validates the exact bounded response using the existing constant-time comparison. The query has the existing three-second handshake deadline and 4096-byte line ceiling; its token must satisfy the existing 32–512-character format. Missing, wrong, malformed, oversized, timed-out, or disconnected handshakes close before adapter access. Existing credentials and the default 2,048-connection capacity are unchanged.

The installer already loads func_env.so for FastAGI and provides the protected environment file to both services. Asterisk 20 documents expression evaluation and the result=1 parenthesized-value response. ENV is the existing environment accessor:

- https://docs.asterisk.org/Certified-Asterisk_20.7_Documentation/API_Documentation/AGI_Commands/get_full_variable/
- https://docs.asterisk.org/Asterisk_20_Documentation/API_Documentation/Dialplan_Functions/ENV/

Asterisk 20 func_env.c source also registers ENV without an escalating-function flag; no live_dangerously setting or wider privilege is needed. Retrieved source SHA-256: d119e309f08b502db04f76c0bb579b6500aa4e3dccb4f8d761cecc09961c605e.

This protects application arguments, not the loopback wire against a privileged local observer. AGI wire debugging records credential replies and keypad input and must remain disabled. Loopback binding and service-UID firewall enforcement remain required.

## Compatibility and production gates

A valid legacy agi_arg_1 handshake remains accepted. An explicitly supplied invalid legacy token is rejected directly and cannot fall back to the new query.

Upgrade the verified gateway first, preserve existing credential files, drain active calls before a service restart, then reload the argument-free dialplan after gateway readiness. Rollback restores the previous argument-bearing dialplan before returning to an older gateway. Do not run the initial stage installer as an update: it creates credentials.

Production acceptance still requires the actual Asterisk 20 process with ENV loaded, a call through the exact live DID, prompt/DTMF/score progression, hangup cleanup and health checks, while preserving the existing Yemot gateway. No service restart, dialplan reload, real call, key rotation or live configuration write was performed here.

## Tests

Twenty-one tests passed in 3.499 seconds:

- Seventeen async FastAGI tests use real local TCP exchanges and a synthetic adapter. Existing prompt/code/leading-zero/DTMF, retry, timeout, disconnect and cleanup cases now run through the new handshake.
- Added cases prove no adapter access before authentication, valid legacy compatibility, no fallback for bad legacy arguments, malformed/missing/oversized response rejection, peer EOF and a bounded authentication deadline.
- Four configuration-renderer tests preserve exact routes, carrier/NAT restrictions and timeout, reject IPv6 configuration and verify the FastAGI dialplan no longer references the token.

Command from extensions/src/telephony/aa-sip-gateway:

    python3 -B -m unittest test_fastagi test_gateway.ConfigTest -v

Receipt: security-sip-evidence/fastagi-auth-tests.log. This verifies source and wire contracts; the actual-Asterisk deployment gate remains separate.
