#!/usr/bin/env bash
# Definitions only. Source from one reviewed root shell holding the deployment lock.

sip_cli() {
    timeout 5 /usr/bin/setpriv --reuid=asterisk --regid=asterisk --clear-groups -- \
        /usr/sbin/asterisk -C /etc/tadazz-aa-sip/asterisk/asterisk.conf -rx "$1"
}

sip_gateway_ready() {
    # Root TCP is intentionally denied by the existing FastAGI owner firewall.
    # Inspect the active unit and its owned loopback listener without connecting.
    timeout 12 /usr/bin/python3 "$SIP_BUNDLE/gateway-ready.py" \
        --stage-dir "$SIP_STAGE" --timeout 10
}

sip_graceful_drain() {
    local budget=45 deadline state pid abort_status=0
    if (( $# )); then budget="$1"; fi
    [[ "$budget" =~ ^[0-9]+$ && "$budget" -ge 1 && "$budget" -le 45 ]] || return 64
    systemctl is-active --quiet tadazz-aa-sip-asterisk.service || return 1
    if sip_cli 'core stop gracefully' >/dev/null; then
        deadline=$((SECONDS + budget))
        while (( SECONDS < deadline )); do
            state=$(timeout 5 systemctl show -p ActiveState --value tadazz-aa-sip-asterisk.service) || break
            pid=$(timeout 5 systemctl show -p MainPID --value tadazz-aa-sip-asterisk.service) || break
            if [[ "$state" == inactive && "$pid" == 0 ]]; then
                printf '%s\n' 'Dedicated Asterisk drained and stopped.'
                return 0
            fi
            [[ "$state" != failed ]] || break
            sleep 1
        done
    fi
    # No files or rules were changed. Restore admission if the drain was too long.
    if ! sip_cli 'core abort shutdown' >/dev/null 2>&1; then abort_status=1; fi
    state=$(timeout 5 systemctl show -p ActiveState --value tadazz-aa-sip-asterisk.service) || return 1
    if [[ "$state" == inactive ]]; then
        # Handles a clean stop racing the abort request; still the original files.
        timeout 10 systemctl start tadazz-aa-sip-asterisk.service || return 1
        abort_status=0
    fi
    systemctl is-active --quiet tadazz-aa-sip-asterisk.service || return 1
    if (( abort_status != 0 )); then
        printf '%s\n' 'SIP drain cancellation failed; admission state requires inspection.' >&2
        return 1
    fi
    printf '%s\n' 'SIP update deferred; original service remains active.' >&2
    return 75
}

sip_install_staged() {
    local name="$1" variant="$2" target owner group mode temporary
    [[ "$name" == gateway || "$name" == dialplan || "$name" == firewall ]] || return 64
    [[ "$variant" == before || "$variant" == after ]] || return 64
    read -r target owner group mode < <(
        /usr/bin/python3 -c '
import json,sys
p=json.load(open(sys.argv[1]))["before"][sys.argv[2]]
print(p["target"],p["uid"],p["gid"],format(p["mode"],"o"))
' "$SIP_STAGE/plan.json" "$name"
    )
    [[ -n "$target" && -n "$owner" && -n "$group" && -n "$mode" ]] || return 1
    temporary=$(mktemp --tmpdir="$(dirname -- "$target")" .tadazz-security-XXXXXX) || return 1
    if ! install -o "$owner" -g "$group" -m "$mode" -- "$SIP_STAGE/$variant/$name" "$temporary"; then
        rm -f -- "$temporary"
        return 1
    fi
    if ! mv -fT -- "$temporary" "$target"; then
        rm -f -- "$temporary"
        return 1
    fi
}
