# Standalone SIP security update

This bundle carries reviewed runtime source 84a08c37a66f39f34ba2131d567a1cb465725819, based on deployed SIP lineage 0ddde67487472ae2d45b3ed3f94009d72da1b1ef. It is independent of the web-image release. Preparation copies three files into a new private staging/rollback directory; it does not install them or run any service/firewall command. No credential content is included, opened by the preparer, copied, or generated.

## Exact installed scope

| Component | Installed path |
| --- | --- |
| FastAGI Python gateway | /usr/share/asterisk/agi-bin/tadazz-aa-fastagi.py |
| Dedicated inbound dialplan | /etc/tadazz-aa-sip/asterisk/extensions.conf |
| Dedicated firewall script | /opt/tadazz-aa-sip/firewall |

The unchanged classic dependency is /usr/share/asterisk/agi-bin/tadazz-aa-sip.agi. The dedicated Asterisk configuration is /etc/tadazz-aa-sip/asterisk/asterisk.conf. The services are tadazz-aa-sip-asterisk.service, tadazz-aa-sip-fastagi.service, tadazz-aa-sip-adapter.service and tadazz-aa-sip-firewall.service.

The preparer accepts only the pinned old/new gateway and firewall source hashes and the pinned classic dependency. It transforms exactly one known AGI application expression, preserving the installed DID and all other dialplan text. It records the original UID/GID/mode, dependency hashes and metadata of the four existing credential files. Unknown source must be reconciled, never overwritten blindly.

Do not use the initial deploy stage or deploy rollback commands for this update: those create/delete credentials and service installation. Do not restart the firewall unit or run its remove/apply lifecycle against an active deployment. Existing root-owned credential files, service units, provider routing, PJSIP/RTP settings, prompts, adapter, Yemot and the web application are outside the update scope.

## Review and prepare on the authorized production host

Verify the externally supplied archive SHA-256 before extraction. Extract to a new directory without restoring archive ownership. The examples assume the verified bundle is /root/tadazz-sip-security-84a08c37-20261203. Choose a new SIP_STAGE if that staging directory already exists.

Keep preparation and activation in one reviewed root shell holding the existing deployment lock. Revalidate before activation if preparation and activation are separate sessions.

    set -Eeuo pipefail
    export PATH=/usr/sbin:/usr/bin:/sbin:/bin
    test "$(id -u)" -eq 0
    umask 077
    SIP_BUNDLE=/root/tadazz-sip-security-84a08c37-20261203
    SIP_STAGE=/root/tadazz-sip-security-stage-84a08c37-20261203
    exec 9>/run/lock/tadazz-aa-sip-deploy.lock
    flock -n 9
    (cd "$SIP_BUNDLE" && sha256sum --check --strict SHA256SUMS)
    source "$SIP_BUNDLE/operator-functions.bash"
    for SIP_UNIT in firewall adapter fastagi asterisk; do
        systemctl is-active --quiet "tadazz-aa-sip-$SIP_UNIT.service"
    done
    test "$(systemctl show -p Restart --value tadazz-aa-sip-asterisk.service)" = on-failure
    test "$(systemctl show -p User --value tadazz-aa-sip-asterisk.service)" = asterisk
    timeout 20 /opt/tadazz-aa-sip/health
    sip_cli 'core show version'
    sip_cli 'module show like func_env.so'
    sip_cli 'core show channels count'
    python3 "$SIP_BUNDLE/prepare.py" prepare --stage-dir "$SIP_STAGE"
    python3 "$SIP_BUNDLE/prepare.py" verify --stage-dir "$SIP_STAGE" --expected before
    SIP_ASTERISK_UID=$(python3 -c 'import json,sys; print(json.load(open(sys.argv[1]))["serviceUids"]["TADA_AA_ASTERISK_UID"])' "$SIP_STAGE/plan.json")
    test "$SIP_ASTERISK_UID" = "$(id -u asterisk)"
    sip_ipv6_rule() {
        /usr/sbin/ip6tables -w 5 "$1" OUTPUT -m owner --uid-owner "$SIP_ASTERISK_UID" -m comment --comment tadazz-aa-sip-asterisk -j DROP
    }
    sip_gateway_ready() {
        timeout 10 python3 - <<'PYREADY'
    import socket, subprocess, time
    while True:
        try:
            subprocess.run(["systemctl", "is-active", "--quiet", "tadazz-aa-sip-fastagi.service"], check=True, timeout=1)
            with socket.create_connection(("127.0.0.1", 3188), timeout=1):
                break
        except (OSError, subprocess.SubprocessError):
            time.sleep(0.25)
    PYREADY
    }

Confirm the actual module output says func_env.so is loaded and that the dedicated instance is Asterisk 20. Check that no unrelated stock Asterisk service/process shares this service UID before extending its IPv6 deny.

The Asterisk unit currently permits AF_INET/AF_NETLINK/AF_UNIX, already excluding IPv6 socket creation. The additional owner-specific IPv6 firewall rule reinforces that boundary and brings apply/verify/remove into agreement; it does not introduce IPv6 carrier routing.

## Graceful drain

The helper calls only the dedicated Asterisk control socket. It asks Asterisk to stop accepting new calls while existing calls finish. It waits at most 45 seconds for a clean inactive state with MainPID 0. If the drain cannot complete, it cancels shutdown, restores the original service if a clean stop raced the cancellation, and returns 75. No source/rule changes have occurred at that point. Continue independent work and retry the update later; do not force a call to hang up.

    sip_graceful_drain 45 || exit "$?"

Use a background-capable execution channel for this bounded wait. The helper never uses core stop now, systemctl stop or kill on active channels.

Asterisk's documented semantics and cancellation command:
https://docs.asterisk.org/Operation/Running-Asterisk/Stopping-and-Restarting-Asterisk-From-The-CLI/

## Activation after successful drain

Keep Asterisk stopped until the gateway, rule and dialplan are ready. Install the gateway first; its valid legacy handshake support keeps the old dialplan compatible. Check each step and use the rollback section on failure.

    sip_install_staged gateway after
    systemctl restart tadazz-aa-sip-fastagi.service
    sip_gateway_ready

The readiness helper requires an active unit and a loopback TCP listener within ten seconds. It sends no application data or credentials. Do not start Asterisk or advance to the new dialplan if gateway readiness fails.

Add only the exact missing IPv6 rule; mark it only after this update added it.

    if sip_ipv6_rule -C; then
        :
    else
        SIP_RULE_STATUS=$?
        test "$SIP_RULE_STATUS" -eq 1
        sip_ipv6_rule -I
        : > "$SIP_STAGE/ipv6-rule-added"
    fi
    sip_install_staged firewall after
    sip_install_staged dialplan after
    python3 "$SIP_BUNDLE/prepare.py" verify --stage-dir "$SIP_STAGE" --expected after
    systemctl start tadazz-aa-sip-asterisk.service

Run the installed health check with a bounded readiness window, then verify the health timer, service states, the source hashes and the exact IPv6 rule. Verify the current web and Yemot health through their established endpoints. Finally make the approved real A&A call: join the exact game, verify prompt/DTMF progression and score authority, then hangup cleanup and the existing Yemot line. A local health response alone is not real-call acceptance.

Keep AGI wire debugging disabled: it can expose credential replies and keypad input even though the secret is no longer in application arguments. Never print credential files or a full process environment.

## Rollback preserving calls and credentials

After a failed command, do not resume the activation sequence. If the original shell exited, open a new reviewed root shell, reacquire the deployment lock, set the same SIP_BUNDLE and SIP_STAGE, source operator-functions.bash, and reconstruct SIP_ASTERISK_UID, sip_ipv6_rule and sip_gateway_ready using the preflight definitions. Do not run prepare again or require an all-before hash state after a partial update; the private staged before/after files are the recovery source.

If Asterisk has restarted, use the same bounded graceful drain first. If active calls prevent drain, abort shutdown and defer rather than forcing termination. If it is already cleanly inactive, do not run a forced stop. Preserve the staging folder throughout.

Restore the prior dialplan before the older gateway. The new gateway accepts the prior token argument; the older gateway requires it. Restore the original firewall file and remove the added rule only if this update's marker exists. Leave a pre-existing matching rule untouched.

    sip_install_staged dialplan before
    sip_install_staged gateway before
    systemctl restart tadazz-aa-sip-fastagi.service
    sip_gateway_ready
    sip_install_staged firewall before
    if test -f "$SIP_STAGE/ipv6-rule-added"; then
        sip_ipv6_rule -C
        sip_ipv6_rule -D
        mv "$SIP_STAGE/ipv6-rule-added" "$SIP_STAGE/ipv6-rule-removed-on-rollback"
    fi
    python3 "$SIP_BUNDLE/prepare.py" verify --stage-dir "$SIP_STAGE" --expected before
    systemctl start tadazz-aa-sip-asterisk.service

Repeat gateway readiness, installed health, web/Yemot checks and a real call. Do not run deployment uninstall rollback, regenerate keys, replace host.env or alter provider routing as part of recovery.

## Package validation and limits

Runtime evidence includes five stateful firewall cases, four renderer cases and 21 FastAGI/renderer cases. Handoff tests add eleven isolated preparation cases and five simulated-service drain cases. Preparation tests verify private rollback copies, source/backup/credential-metadata drift, current-DID preservation and fail-closed scope. Drain tests verify clean completion, busy-call cancellation, stop/abort race recovery and failed-command cancellation.

The archive contains only source, tooling, instructions and sanitized fixture evidence. No production files were read by its build, no production call was made and no update was activated during packaging. Actual installed-baseline reconciliation, service readiness and real-call acceptance remain deployment gates.
