# A&A inbound SIP gateway

This dedicated IPv4 Asterisk instance accepts the configured Tadazz A&A DID.
Asterisk handles signaling, A-law RTP, prompts and DTMF. The local Tadazz
adapter owns the access-code, roster and scoring state.

## Configure

- Install Asterisk 20 and its PJSIP, IP endpoint identification, RTP, AGI
  and WAV modules, plus Python 3.12. Ubuntu 24.04 provides the asterisk and
  asterisk-modules packages. Use the host's supported package updates.
- Render into a new staging directory by passing --did with the exact E.164
  SIP Request-URI user and --bind-ip with the gateway's local IPv4
  address to render_config.py. If the host is behind one-to-one NAT, also
  pass --external-ip with the advertised IPv4 and --local-net with the
  actual local IPv4 subnet. Install the rendered pjsip.conf, extensions.conf
  and rtp.conf on the dedicated Asterisk instance. The dialplan sets an
  absolute 90-minute timeout per call.
- Install tadazz-aa-sip.agi as a root-owned executable at
  /usr/share/asterisk/agi-bin/tadazz-aa-sip.agi. Configure
  TADA_AA_SIP_DID for Asterisk with the same exact DID passed to the renderer.
  Set TADA_AA_SIP_TOKEN_FILE to the path of a root-owned 0640 token file
  readable by the Asterisk group. Provision the same token for the loopback
  adapter. TADA_AA_SIP_TOKEN is also accepted from the service environment
  when no token file is configured.
- Install the authorized prerecorded WAV assets as 8 kHz mono 16-bit PCM in
  the Asterisk sounds directory at tadazz/aa/000.wav through
  tadazz/aa/007.wav. The cues are intro, joined, correct, incorrect,
  neutral, silence, code retry and optional answer acknowledgement. Asterisk
  transcodes the WAV playback to the negotiated A-law stream.
- At the edge and on the host, allow UDP destinations 5060 and 18000–22001
  only from the published A&A IPv4 ranges in pjsip.conf.in. This includes
  RTCP. Keep translated UDP ports the same as the configured ports and
  disable SIP ALG. The adapter binds to loopback on TCP 3187. Keep Asterisk
  HTTP, AMI, ARI and the adapter outside public routing.
- Direct A&A delivery targets sip:<exact-DID>@<gateway-host>:5060 for this
  DID. The source IP must match the A&A endpoint and the Request-URI user
  must match the dialplan exactly. The endpoint has no outbound route or
  registration. Check the rendered endpoint, dialplan, module list, audio
  presence, and edge rules before changing the DID's provider destination.

## Optional FastAGI process

The default renderer selects the local executable. Set `--fastagi` to
render the loopback FastAGI dialplan for an isolated capacity trial.
Start `tadazz-aa-fastagi.py` with Python 3.12 from a directory that also
contains `tadazz-aa-sip.agi`. The listener binds to `127.0.0.1:3188`.
It handles each Asterisk channel asynchronously with the existing route,
game adapter and channel timeout. During the welcome and code retry
prompts, Asterisk collects the six-digit code before FastAGI forwards it
as individual digit events. A partial timeout retains the digits locally
and checks the adapter's entry deadline before resuming collection.

Configure `TADA_AA_SIP_DID` and the adapter token for the FastAGI process.
Provision a distinct `TADA_AA_FASTAGI_TOKEN` of at least 32 characters for
both Asterisk and FastAGI. Before adapter access, FastAGI requests the existing
process credential with GET FULL VARIABLE and the Asterisk ENV function,
which requires func_env.so. The generated dialplan does not contain the
token in its application arguments. Keep AGI wire debugging disabled because
it records credential replies and keypad input. Keep both listener ports on
loopback and keep token values out of command-line arguments.

Upgrade the gateway before loading the new argument-free dialplan. Valid
legacy argument-based handshakes remain supported during this rollout, but
an invalid legacy argument never falls back to the environment query.
Rollback restores the old dialplan before an older gateway. Preserve the
existing token files; this protocol change does not require key rotation.
Drain active calls before restarting the FastAGI service.

The default maximum is 2,048 concurrent FastAGI connections. Override
that count with `--max-connections` according to measured capacity.
Each session uses one local Asterisk socket and typically one persistent
socket to the adapter. Size the FastAGI service's file descriptor allowance
for both connections per active call, plus process overhead. Inspect
Asterisk channel and task limits independently.

At a fixed call rate and fixture, compare classic AGI and FastAGI on
process memory, first prompt latency, received DTMF, authoritative scores,
cleanup and concurrent-call duration.

## Local adapter exchange

Each JSON POST to http://127.0.0.1:3187/v1/aa-sip/call includes a bearer
token, the configured DID, a per-call UUID, a per-event UUID, and a numeric
caller ID or null. Caller-ID restrictions yield null. The AGI sends start
before answering and requires an explicit continue from the adapter. It
sends digit with a single keypad character or poll after a quiet wait.
Continue responses may carry up to eight fixed cue IDs. In classic AGI,
the first digit during the welcome or code-retry prompt interrupts
playback and goes directly to the adapter. During other prompt
sequences, the first digit interrupts the current cue, then waits for
any remaining cues in that response before it goes to the adapter.
This allows a queued correct or incorrect cue to play after the
answer-acknowledgement cue.

Each adapter event has a five-second end-to-end deadline. A stale keep-alive
connection can be retried under that deadline with the same event UUID.
Asterisk hangup, a terminal adapter response or a gateway failure ends
the call. The AGI also makes a bounded best-effort hangup request using a
single event UUID for its retries.

Asterisk creates one local AGI process and RTP/RTCP pair per active call.
During a capacity run, measure PJSIP dialogs, AGI process RSS and task
limits, Asterisk and adapter file descriptors, RTP packet loss, DTMF and
prompt traces, and adapter poll and vote latency. The RTP port range
contains 2,001 pairs. The default quiet wait is spread over 900–1,100 ms
per call, so backend polls can approach one per active caller per second.
Use the measured media and adapter results to determine supported concurrency.

Run the focused gateway tests with python3 -B -m unittest discover -s
extensions/src/telephony/aa-sip-gateway -p 'test_*.py' from the repo root.

- [A&A Asterisk configuration](https://support.aa.net.uk/VoIP_Phones_-_Asterisk)
- [A&A SIP and RTP firewall ranges](https://support.aa.net.uk/VoIP_Firewall)
- [Asterisk PJSIP behind NAT](https://docs.asterisk.org/Configuration/Channel-Drivers/SIP/Configuring-res_pjsip/Configuring-res_pjsip-to-work-through-NAT/)
