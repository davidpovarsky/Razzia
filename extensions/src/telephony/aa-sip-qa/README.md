# Isolated A&A SIP QA

This harness sends SIP with SIPp and sends RFC 4733 digits from the negotiated
media socket. It verifies received A-law prompts against the actual audio
samples. Both paths exercise the rendered Asterisk gateway and the Tadazz
adapter. The default backend is a two-room synthetic pilot-phone fixture.
`--actual` starts the real Hono, Socket.IO and Game components with two synthetic
quizzes.

## Run

Use an Ubuntu x86-64 runner with Python 3.12, Node, Asterisk 20, SIPp 3.7, and
the rendered 8 kHz A&A WAVs. Point `--runtime` at the root of a compatible
Ubuntu package extraction containing Asterisk, SIPp and their shared
libraries. The actual backend also needs the checkout's workspace dependencies.

From the repository root, set `runtime`, `prompts` and `receipt_dir` to local
absolute paths. Use a new output directory for each run.

```sh
sudo unshare --net sh -c '
  ip link set lo up
  qa_uid=$1
  qa_gid=$2
  shift 2
  exec setpriv --reuid "$qa_uid" --regid "$qa_gid" --init-groups \
    prlimit --nofile=16384:16384 "$@"
' sh "$(id -u)" "$(id -g)" python3 -B \
  "$PWD/extensions/src/telephony/aa-sip-qa/run.py" \
  --runtime "$runtime" --prompts "$prompts" --output "$receipt_dir" \
  --gateway "$PWD/extensions/src/telephony/aa-sip-gateway" \
  --adapter "$PWD/extensions/src/telephony/pilot-runtime/aa-sip-pilot.cjs" \
  --modules "$PWD/extensions/deployment/aa-sip/modules.conf" \
  --calls 10 --rate 8 --hold 30
```

- To exercise actual scoring and reconnect, use `--calls 4 --rate 4 --hold 46
  --actual --reconnect --same-call-duplicate`. The first wave waits for
  both games to accept answers. The hold allows the natural reveal to play
  each caller's correct or incorrect prompt. The second wave dials from the
  same synthetic identities and repeats the key after reconnect.
  The default same-call duplicate is sent 2.5 seconds after the first key.
  Add `--duplicate-after-ack` to run a separate profile that waits for the
  acknowledgement audio before sending the repeat.
- To exercise a sustained hold with recurring media, use `--calls 10
  --rate 5 --hold 1800 --exercise-every 60`. Each periodic repeat of the
  original key should receive the neutral cue and leave the accepted score
  unchanged.
- To compare concurrent tiers, keep the module manifest, host and call-start
  profile constant. Set `--hold` long enough for the last caller to join
  before the first disconnects. A SIPp peak includes pending dialogs. Use
  the synthetic backend's peak active roster count to verify fully joined
  concurrency.
- To test FastAGI when the service is available, pass `--fastagi` with its
  Python entry point. The runner substitutes the AGI URI in its temporary
  dialplan, starts the service in the namespace and gives it a distinct token.
- Use `--leading-zero --calls 1` to exercise a synthetic six-digit access code
  with a leading zero over RFC 4733 on the selected gateway.
- Add `--diagnostics` to a synthetic FastAGI run to record stage-specific SIP
  counts, FastAGI command and adapter outcomes, Node HTTP timing and host
  pressure. The signaling, media and scoring checks use the same pass criteria.
  The probes record aggregate counts and timing buckets. The raw SIPp error
  trace may contain the synthetic identities used in the scenario.
- Add `--transport-stall start` or `--transport-stall poll` to a one-call
  diagnostics run to pause its private adapter for about 5.7 seconds at that
  exchange. The poll profile triggers after the first accepted answer. The
  receipt checks retry timing and whether the original event ID was preserved
  without recording the ID itself.

Only loopback is available in the namespace. The runner creates a private
Asterisk configuration, uses a synthetic DID and caller identities, and
substitutes the loopback SIP caller address for the carrier allowlist. Fixture
games and their storage live under the output directory.

## Read receipts

Each run keeps its JSON receipt, SIPp statistics and local process logs in its
output folder. To combine sanitized receipts, run
`python3 -B extensions/src/telephony/aa-sip-qa/summarize.py RUN_DIRECTORY ...`.

Receipt fields distinguish SIPp dialogs started and completed, calls with RTP
and ordered media cues, actual accepted/scored answers, and peak joined
roster occupancy. Sequence-gap counts cover calls that received RTP. The
sampled receive jitter measures contiguous 20 ms PCMA frames and
includes the load generator's userspace scheduling. The answer-to-ack value
starts when the sender schedules the answer event and ends at the first
recognized acknowledgement packet. Asterisk, adapter and AGI memory are sampled
RSS. Aggregate AGI RSS includes mapped pages shared between processes.
