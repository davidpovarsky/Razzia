#!/bin/sh
set -eu

root=${1:-}
case "$root" in
    ""|/*) ;;
    *) printf '%s\n' 'Expected an absolute image root' >&2; exit 1 ;;
esac
state_dir="${root%/}/var/lib/nginx"
nginx_gid=$(awk -F: '$1 == "nginx" { print $3 }' "${root%/}/etc/group")
case "$nginx_gid" in
    ''|*[!0-9]*) printf '%s\n' 'Expected one nginx group in the runner' >&2; exit 1 ;;
esac
for directory in "$state_dir" "$state_dir/tmp"; do
    if [ ! -d "$directory" ] || [ -L "$directory" ]; then
        printf 'Expected an Nginx state directory at %s\n' "$directory" >&2
        exit 1
    fi
done

# Workers spill into their existing private temp subdirectories. They only
# need to traverse these root-controlled parents under Supervisor.
chown "0:$nginx_gid" "$state_dir" "$state_dir/tmp"
chmod 0750 "$state_dir"
chmod 0710 "$state_dir/tmp"
