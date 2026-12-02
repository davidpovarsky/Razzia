# Tadazz A&A SIP deployment

The London instance hosts a separate inbound Asterisk service and a separate
adapter. Calls from A&A use IPv4 UDP 5060 and UDP 18000–22001. The adapter
listens on 127.0.0.1:3187 and uses the existing game API on
127.0.0.1:3000. The current app and Yemot gateway stay in service
throughout deployment and rollback.

## Preflight

- Use the integrated and tested Git SHA plus the eight verified prompts in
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

## OCI attachment and A&A activation

Use a dedicated NSG in the existing VCN. Populate it from
`oci-ingress.json` with `oci network nsg rules add --nsg-id "$AA_NSG" --from-json file://.../oci-ingress.json`.
These eight stateful UDP ingress rules cover the four published A&A IPv4
networks. Preserve the prior groups when attaching the new group to this VNIC.
Use a fresh VNIC ETag with `--if-match` when writing the combined NSG list
and record the new group and its returned rule IDs. Inspect final effective
ingress. OCI connection tracking permits replies to accepted traffic.
Verify the host chain independently. This pilot uses IPv4, so it adds no
IPv6 ingress rule or DNS record. The adapter's IPv6 egress is dropped. [A&A firewall](https://support.aa.net.uk/VoIP_Firewall)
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

The first command takes the deployment offline and leaves the stage available.
The second removes the pilot service files, packet rules, app code, staged
keys, managed AGI and prompts, and adapter account. Preserve the dedicated
Asterisk state/logs for operational review. Verify the new ports are closed,
the prior host firewall is effective and the current app and Yemot service
are healthy. Stage the same verified release again when restoring the pilot.
