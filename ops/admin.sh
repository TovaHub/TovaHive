#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
action=${1:-bootstrap}
if [[ $# -gt 1 || ( $action != bootstrap && $action != reset ) ]]; then
  echo "Run bash ops/admin.sh [bootstrap|reset]" >&2
  exit 2
fi
if [[ ! -t 0 ]]; then
  echo "Set the password in an interactive terminal." >&2
  exit 1
fi
IFS= read -r -s -p 'New password for admin (at least 8 characters): ' first
printf '\n' >&2
IFS= read -r -s -p 'Confirm password: ' second
printf '\n' >&2
if [[ $first != "$second" ]]; then
  echo "Passwords do not match. The account was not changed." >&2
  exit 1
fi
printf '%s\n' "$first" | "${TOVAHIVE_BIN:-tovahive}" account "$action" admin
