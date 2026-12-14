#!/usr/bin/env bash
# Activate a root-owned immutable release using the existing host PM2 daemon.
set -euo pipefail
base=/opt/tovahive
app=tovahive
export PATH=/usr/local/bin:/usr/sbin:/usr/bin:/bin PM2_HOME=/root/.pm2
release_id=${1:-}
[[ $EUID == 0 && $release_id =~ ^[0-9a-f]{40}$ ]] || { echo "Run as root with a full release commit ID." >&2; exit 2; }
release="$base/releases/$release_id"
[[ -x "$release/tovahive" && -f "$release/ops/run-tovahive.py" ]]
[[ -f "$release/ops/ecosystem.config.cjs" ]]
[[ -f /etc/tovahive/tovahive.env && -S "$PM2_HOME/pub.sock" ]]
exec 9>/run/lock/tovahive-deploy.lock
flock -n 9 || { echo "Another TovaHive deployment is in progress." >&2; exit 1; }
# Check the selected SQLite file as the service account before stopping an existing release.
(cd "$release" && python3 -I ops/run-tovahive.py check-db)
previous=$(readlink -f "$base/current" || true)
[[ -d "$previous" ]] || previous=
owns_listener() {
  local pid
  pid=$(pm2 pid "$app")
  [[ "$pid" =~ ^[1-9][0-9]*$ ]] && ss -H -lntp 'sport = :3302' | grep -F "pid=$pid," >/dev/null
}
if [[ -n "$(ss -H -lnt 'sport = :3302')" ]] && ! owns_listener; then
  echo "3302 has a listener outside the TovaHive PM2 process." >&2
  exit 1
fi
tmp_link="$base/.current-$$"
trap 'rm -f "$tmp_link"' EXIT
switch_to() {
  ln -s -- "$1" "$tmp_link"
  mv -Tf -- "$tmp_link" "$base/current"
}
start_release() {
  local target=$1
  # Recreate only this entry so PM2 retains the new immutable cwd and entrypoint.
  if pm2 describe "$app" >/dev/null 2>&1; then pm2 delete "$app" >/dev/null || return 1; fi
  pm2 start "$target/ops/ecosystem.config.cjs" --only "$app" >/dev/null || return 1
  for ((attempt=1; attempt<=20; attempt++)); do
    if owns_listener && curl --noproxy '*' -fsS --max-time 2 http://127.0.0.1:3302/api/health 2>/dev/null |
        python3 -c 'import json,sys; sys.exit(json.load(sys.stdin).get("ok") is not True)' 2>/dev/null; then
      return 0
    fi
    sleep 1
  done
  return 1
}
if start_release "$release"; then
  switch_to "$release"
  pm2 save >/dev/null
  echo "TovaHive ready at commit $release_id"
  exit 0
fi
if [[ -n "$previous" ]] && start_release "$previous"; then
  echo "Previous TovaHive release restored." >&2
else
  if pm2 describe "$app" >/dev/null 2>&1; then pm2 delete "$app" >/dev/null; fi
  echo "No healthy TovaHive release is running." >&2
fi
exit 1
