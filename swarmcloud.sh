#!/bin/sh
set -eu
root=$(CDPATH='' cd -- "$(dirname -- "$0")" && pwd)
if ! command -v node >/dev/null 2>&1; then
    echo 'Install Node.js 22.20 or newer and reopen the terminal.' >&2
    exit 1
fi
exec node "$root/backend/local.mjs" "$@"
