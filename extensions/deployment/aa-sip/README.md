# Tadazz A&A SIP deployment

The London instance hosts a separate inbound Asterisk service and a separate
adapter. Calls from A&A use IPv4 UDP 5060 and UDP 18000–22001. The adapter
listens on 127.0.0.1:3187 and uses the existing game API on
127.0.0.1:3000. The current app and Yemot gateway stay in service
throughout deployment and rollback.

## Preflight

- Use the integrated and tested Git SHA plus the nine verified prompts in
  a root-controlled staging directory. Record their SHA-256 and the Git
  revision. Verify there is no pre-existing Asterisk installation, no
  conflicting listener and no existing Tadazz SIP units or packet rules.
- Confirm that the OCI VNIC still maps public IPv4 132.145.25.168 to local
  10.0.0.149 on enp0s6, subnet 10.0.0.0/24, in uk-london-1. Read its
  attached OCI network security groups and subnet security lists with the
  authorized London tenancy identity. Their permissions are additive.
  Resolve any existing ingress granting other sources access to SIP or RTP
  without changing unrelated rules.
- Verify both existing containers are healthy and save the current release
  references and health results. Verify the paired pilot secret and absence
  of global active game overrides using the deployment credential helper.
  That helper reads and compares credentials locally and emits no values.
  Keep the previous A&A routing settings and the relevant OCI rule and
  membership IDs in protected operator records. [Oracle VNIC documentation](https://docs.oracle.com/en-us/iaas/Content/Network/Tasks/managingVNICs.htm)

## Stage and check locally

Use the native Noble Asterisk 20 and matching modules from the signed Ubuntu
archive. Mask the stock service before installation so the package cannot start
its sample configuration. Review the package delta and confirm the stock
service remains masked and inactive. The scripts stage a separate instance.
The package and its mask remain after a Tadazz SIP rollback.

```sh
sudo systemctl mask asterisk.service
sudo apt-get install --no-install-recommends asterisk
sudo bash extensions/deployment/aa-sip/deploy stage \
  "$VERIFIED_CHECKOUT" "$VERIFIED_PROMPTS" "$AA_DID" \
  enp0s6 10.0.0.149 132.145.25.168 10.0.0.0/24
```

The stage generates an AGI token, creates the independent non-login container
UID, copies the existing pilot secret to a dedicated protected local file and
renders the exact DID and public NAT addresses. It leaves all new services
disabled. The adapter starts from the existing local Tadazz image by immutable
ID, overrides the entrypoint, and uses the staged standalone CJS files with
the image's Node. The image must remain available while this deployment
is staged. Asterisk's runtime and persistent state live in dedicated
directories. The AGI and prompts are installed at their expected system paths.

Start and complete local checks before OCI attachment and provider routing.

```sh
sudo bash extensions/deployment/aa-sip/deploy start
sudo bash extensions/deployment/aa-sip/deploy health
```

Check the adapter readiness, private API response, expected UDP socket and
active Asterisk PJSIP transport and endpoint. The firewall service runs before
either call service. Its rules attach before the stock INPUT rejection. They
scope ingress to the local IPv4/VNIC and A&A, scope Asterisk egress to the A&A
ranges plus the adapter, and scope adapter egress to its two loopback sockets.
Systemd restores these additions after the host's baseline rules on reboot.
Repeat health after administrative firewall reloads. Confirm the existing
Yemot gateway and web app health again.

## Optional FastAGI mode

Classic AGI remains the default. To stage a release approved for FastAGI, use
the same staging arguments with `--fastagi` immediately after `stage`.

```sh
sudo bash extensions/deployment/aa-sip/deploy stage --fastagi \
  "$VERIFIED_CHECKOUT" "$VERIFIED_PROMPTS" "$AA_DID" \
  enp0s6 10.0.0.149 132.145.25.168 10.0.0.0/24
```

The optional Python service uses its own non-login account and listens on
127.0.0.1:3188. Asterisk connects to that port, and FastAGI connects to the
adapter on 127.0.0.1:3187. The host filter restricts those connections by
service UID. OCI rules and provider routing use the same public SIP and
RTP ports in either mode.

The installer generates a separate token for Asterisk to authenticate to
FastAGI. It gives the FastAGI service its adapter credential through
systemd. The deployment health probe checks the optional unit and loopback
listener when selected. To switch modes, roll back the staged deployment
and stage the verified release in the desired mode. Record the selected mode
for recovery.


## Operational monitoring

When Asterisk starts, systemd starts the local health timer. It runs after
one minute and then every five minutes. The probe checks service state, the
adapter's readiness, Asterisk's SIP transport and carrier endpoint, loopback
listeners and host rules. Failures log the name of the failing check in the
journal. A periodic probe sends no call traffic or external notification and
makes no configuration changes. Carrier routing and live call behavior are
verified separately during activation and recovery.

```sh
sudo systemctl list-timers tadazz-aa-sip-health.timer
sudo journalctl -u tadazz-aa-sip-health.service -p warning --since '24 hours ago'
sudo /opt/tadazz-aa-sip/health
```

## OCI attachment and A&A activation

Use a dedicated NSG in the existing VCN. Populate it from
`oci-ingress.json` with `oci network nsg rules add --nsg-id "$AA_NSG" --from-json file://.../oci-ingress.json`.
These eight stateful UDP ingress rules cover the four published A&A IPv4
networks. Preserve the prior groups when attaching the new group to this VNIC.
Use a fresh VNIC ETag with `--if-match` when writing the combined NSG list
and record the new group and its returned rule IDs. Inspect final effective
ingress. OCI connection tracking permits replies to accepted traffic.
Verify the host chain independently. This pilot uses IPv4, so it adds no
IPv6 ingress rule or DNS record. IPv6 egress is dropped for Asterisk, the
adapter, and the optional FastAGI service. [A&A firewall](https://support.aa.net.uk/VoIP_Firewall)
[OCI NSG rule add](https://docs.oracle.com/en-us/iaas/tools/oci-cli/latest/oci_cli_docs/cmdref/network/nsg/rules/add.html)
[OCI VNIC update](https://docs.oracle.com/en-us/iaas/tools/oci-cli/latest/oci_cli_docs/cmdref/network/vnic/update.html)

Set only the new A&A number to the verified destination and supported exact
Request-URI DID using the provider's routing controls, with UDP port 5060
at 132.145.25.168. Verify a real inbound call, two-way RTP, DTMF, the approved
game invite, hangup cleanup, and a concurrent call to the existing Yemot number.
Confirm end-to-end behavior before declaring the pilot live.

## Rollback

Restore only the A&A number's previous destination. Detach only the new
NSG using a fresh read/ETag, preserve all other memberships, then remove the
dedicated unused NSG. If urgent, stop the A&A services first.

```sh
sudo bash extensions/deployment/aa-sip/deploy stop
sudo bash extensions/deployment/aa-sip/deploy rollback
```

The first command stops the services and health timer and leaves the stage available.
The second removes the pilot service files, packet rules, app code, staged
keys, managed AGI and prompts, and adapter account. Preserve the dedicated
Asterisk state/logs for operational review. Verify the new ports are closed,
the prior host firewall is effective and the current app and Yemot service
are healthy.

## Release backup and restore

Keep the full deployed Git commit reachable from a release ref or a verified
source archive. Record the prompt variant, artifact SHA-256, adapter image
ID, netmask and bind/advertise addresses, exact DID, prior A&A routing, and
the AGI mode and OCI membership and rule IDs in the protected release record. The prompt
archive includes both rendered variants and per-variant checksums.

Restore the prompt artifact with the authorized Windows archive helper to a
new path.

```powershell
py -3 "$env:USERPROFILE\.local\bin\archive-object.py" get `
  --remote evidence/Tadazz/aa-sip-20261202/tadazz-aa-sip-prompt-audio-d55673ee.tar.gz `
  --sha256 5557404cd133c78c7a8f6f284952e169410b43824e06601c0ef64c18724ddaf6 `
  --dest "$PromptArchive"
```

The archived artifact below is for the original eight-prompt release. For
production revisions with the nine-prompt contract, stage the checksum-verified
release prompt set that includes 008.wav and uses the original pilot join cue
at 001.wav. The UK line uses the en-gb set.

Verify the full Git SHA in the trusted repository. Create a new staging
directory and extract only the deployed SIP source from that commit. Verify
the prompt archive again after transfer and check every WAV in the chosen
variant. Set `RELEASE_SHA` from the verified release record and set
`PROMPT_VARIANT` to the recorded `rendered-he` or `rendered-en-gb` variant.

```bash
set -euo pipefail
test "$(git -C "$RUNTIME_REPO" rev-parse --verify "$RELEASE_SHA^{commit}")" = "$RELEASE_SHA"
mkdir -m 0700 -- "$VERIFIED_CHECKOUT" "$PROMPT_ROOT"
git -C "$RUNTIME_REPO" archive "$RELEASE_SHA" -- \
  extensions/deployment/aa-sip extensions/src/telephony/aa-sip-gateway \
  extensions/src/telephony/pilot-runtime/aa-sip-pilot.cjs \
  extensions/src/telephony/pilot-runtime/aa-sip-adapter.cjs \
  extensions/src/telephony/pilot-runtime/tada-audio-logic.cjs | tar -x -C "$VERIFIED_CHECKOUT"
printf '%s  %s\n' \
  5557404cd133c78c7a8f6f284952e169410b43824e06601c0ef64c18724ddaf6 "$PROMPT_ARCHIVE" \
  | sha256sum --check --strict
case "$PROMPT_VARIANT" in rendered-he|rendered-en-gb) ;; *) exit 1 ;; esac
tar -xzf "$PROMPT_ARCHIVE" -C "$PROMPT_ROOT" --no-same-owner --no-same-permissions "$PROMPT_VARIANT"
VERIFIED_PROMPTS="$PROMPT_ROOT/$PROMPT_VARIANT"
(cd "$VERIFIED_PROMPTS" && sha256sum --check --strict SHA256SUMS)
```

With the verified source and prompts in root-controlled staging on London,
follow the staging and local readiness procedure using the saved DID, AGI
mode and network settings. The installer generates a fresh AGI token and derives the
pilot credential from the live Tadazz and Yemot services using the same
local comparison it performs during initial deployment. Restore the dedicated
OCI rule attachment and A&A route only after local health passes. Repeat the
live call tests and check the existing Yemot service.
