#!/usr/bin/python3
"""Render staging files for the dedicated IPv4 Asterisk instance."""

import argparse
import ipaddress
import re
from pathlib import Path


def unicast_address(value):
    address = ipaddress.IPv4Address(value)
    if address.is_unspecified or address.is_multicast or address.is_reserved:
        raise argparse.ArgumentTypeError("expected a specific IPv4 unicast address")
    return address


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--did", required=True, help="exact E.164 Request-URI user")
    parser.add_argument("--bind-ip", type=unicast_address, required=True)
    parser.add_argument("--fastagi", action="store_true", help="use the optional loopback FastAGI")
    parser.add_argument("--external-ip", type=unicast_address)
    parser.add_argument("--local-net", type=ipaddress.IPv4Network)
    parser.add_argument("--output-dir", type=Path, required=True, help="new staging directory")
    args = parser.parse_args()
    if not re.fullmatch(r"\+[1-9][0-9]{6,14}", args.did):
        parser.error("--did must use exact E.164 form")
    if (args.external_ip is None) != (args.local_net is None):
        parser.error("NAT requires both --external-ip and --local-net")

    nat_settings = ""
    if args.local_net is not None:
        if args.bind_ip not in args.local_net or args.external_ip in args.local_net:
            parser.error("--local-net must contain --bind-ip and exclude --external-ip")
        if args.external_ip.is_loopback or args.local_net.prefixlen == 0:
            parser.error("NAT requires an external unicast address and a specific local network")
        nat_settings = "\n".join(
            (
                f"local_net={args.local_net}",
                f"external_signaling_address={args.external_ip}",
                f"external_media_address={args.external_ip}",
            )
        )

    agi_target = "/usr/share/asterisk/agi-bin/tadazz-aa-sip.agi"
    if args.fastagi:
        agi_target = "agi://127.0.0.1:3188/tadazz-aa-sip,${ENV(TADA_AA_FASTAGI_TOKEN)}"

    source = Path(__file__).resolve().parent
    configs = {
        "pjsip.conf": (source / "pjsip.conf.in")
        .read_text(encoding="ascii")
        .replace("{{BIND_IP}}", str(args.bind_ip))
        .replace("{{NAT_SETTINGS}}", nat_settings),
        "extensions.conf": (source / "extensions.conf.in")
        .read_text(encoding="ascii")
        .replace("{{DID}}", args.did)
        .replace("{{AGI_TARGET}}", agi_target),
        "rtp.conf": (source / "rtp.conf").read_text(encoding="ascii"),
    }
    args.output_dir.mkdir()
    for name, config in configs.items():
        (args.output_dir / name).write_text(config, encoding="ascii", newline="\n")


if __name__ == "__main__":
    main()
