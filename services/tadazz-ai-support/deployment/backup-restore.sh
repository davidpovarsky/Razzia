#!/usr/bin/env bash
# Online SQLite backup, integrity check, and verified restore for Tadazz AI Support.
# Enforces 0700 directory and 0600 file permissions; never prints secrets or data rows.
set -euo pipefail
umask 077

DBS=("support.sqlite" "identity.sqlite")

usage() {
  cat <<'EOF' >&2
Usage:
  backup-restore.sh backup  <data_dir> <backup_dir>
  backup-restore.sh verify  <backup_dir>
  backup-restore.sh restore <backup_dir> <target_dir> [--force]
EOF
  exit 2
}

sqlite_backup() {
  local src="$1"
  local dst="$2"
  if command -v sqlite3 >/dev/null 2>&1; then
    sqlite3 "$src" ".timeout 5000" ".backup '$dst'"
  elif command -v python3 >/dev/null 2>&1; then
    python3 - "$src" "$dst" <<'PY'
import sqlite3, sys
src_path, dst_path = sys.argv[1], sys.argv[2]
src = sqlite3.connect(src_path, timeout=5.0)
dst = sqlite3.connect(dst_path)
try:
    src.backup(dst)
finally:
    dst.close()
    src.close()
PY
  else
    echo "Neither sqlite3 nor python3 is available for online SQLite backup" >&2
    exit 1
  fi
  chmod 0600 "$dst"
}

sqlite_integrity_check() {
  local db="$1"
  local res
  if command -v sqlite3 >/dev/null 2>&1; then
    res="$(sqlite3 "$db" "PRAGMA integrity_check;")"
  elif command -v python3 >/dev/null 2>&1; then
    res="$(python3 - "$db" <<'PY'
import sqlite3, sys
conn = sqlite3.connect(sys.argv[1])
try:
    row = conn.execute("PRAGMA integrity_check;").fetchone()
    print(row[0] if row else "failed")
finally:
    conn.close()
PY
)"
  else
    echo "Neither sqlite3 nor python3 is available for integrity check" >&2
    exit 1
  fi
  if [[ "$res" != "ok" ]]; then
    echo "SQLite integrity check failed for $(basename "$db"): $res" >&2
    exit 1
  fi
}

cmd_backup() {
  local data_dir="$1"
  local backup_dir="$2"

  [[ -d "$data_dir" ]] || { echo "Data directory not found: $data_dir" >&2; exit 1; }
  mkdir -p "$backup_dir"
  chmod 0700 "$backup_dir"

  local sums_tmp="$backup_dir/.SHA256SUMS.tmp"
  : > "$sums_tmp"
  chmod 0600 "$sums_tmp"

  local backed_up=0
  for db in "${DBS[@]}"; do
    local src="$data_dir/$db"
    if [[ -f "$src" ]]; then
      local tmp="$backup_dir/.${db}.tmp"
      local dst="$backup_dir/$db"
      rm -f "$tmp"
      sqlite_backup "$src" "$tmp"
      sqlite_integrity_check "$tmp"
      mv -f "$tmp" "$dst"
      chmod 0600 "$dst"
      (cd "$backup_dir" && sha256sum "$db") >> "$sums_tmp"
      backed_up=$((backed_up + 1))
    fi
  done

  if [[ "$backed_up" -eq 0 ]]; then
    rm -f "$sums_tmp"
    echo "No SQLite databases found in $data_dir" >&2
    exit 1
  fi

  mv -f "$sums_tmp" "$backup_dir/SHA256SUMS"
  chmod 0600 "$backup_dir/SHA256SUMS"
  echo "Backup complete ($backed_up databases verified, mode 0600)"
}

cmd_verify() {
  local backup_dir="$1"
  [[ -d "$backup_dir" ]] || { echo "Backup directory not found: $backup_dir" >&2; exit 1; }
  [[ -f "$backup_dir/SHA256SUMS" ]] || { echo "Missing SHA256SUMS in $backup_dir" >&2; exit 1; }

  (cd "$backup_dir" && sha256sum -c SHA256SUMS >/dev/null)

  local checked=0
  for db in "${DBS[@]}"; do
    local f="$backup_dir/$db"
    if [[ -f "$f" ]]; then
      sqlite_integrity_check "$f"
      local perm
      perm="$(stat -c '%a' "$f")"
      if [[ "$perm" != "600" ]]; then
        echo "Unexpected permissions on $db: $perm (expected 600)" >&2
        exit 1
      fi
      checked=$((checked + 1))
    fi
  done

  [[ "$checked" -gt 0 ]] || { echo "No database files verified in $backup_dir" >&2; exit 1; }
  echo "Backup verified ($checked databases OK)"
}

cmd_restore() {
  local backup_dir="$1"
  local target_dir="$2"
  local force="${3:-}"

  cmd_verify "$backup_dir"

  mkdir -p "$target_dir"
  chmod 0700 "$target_dir"

  for db in "${DBS[@]}"; do
    local src="$backup_dir/$db"
    if [[ -f "$src" ]]; then
      local dst="$target_dir/$db"
      if [[ -f "$dst" && "$force" != "--force" ]]; then
        echo "Refusing to overwrite existing $dst without --force" >&2
        exit 1
      fi
      local tmp="$target_dir/.${db}.restore.tmp"
      rm -f "$tmp" "$dst-wal" "$dst-shm"
      cp -p "$src" "$tmp"
      chmod 0600 "$tmp"
      sqlite_integrity_check "$tmp"
      mv -f "$tmp" "$dst"
      chmod 0600 "$dst"
    fi
  done

  echo "Restore complete to $target_dir (mode 0600)"
}

[[ $# -ge 2 ]] || usage
case "$1" in
  backup)
    [[ $# -eq 3 ]] || usage
    cmd_backup "$2" "$3"
    ;;
  verify)
    [[ $# -eq 2 ]] || usage
    cmd_verify "$2"
    ;;
  restore)
    [[ $# -eq 3 || ( $# -eq 4 && "$4" == "--force" ) ]] || usage
    cmd_restore "$2" "$3" "${4:-}"
    ;;
  *)
    usage
    ;;
esac
