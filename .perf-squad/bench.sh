#!/bin/sh
# Build, then benchmark: .perf-squad/bench.sh [repo-or-worktree-dir] [lyrics|aesthetic|focus|start ...]
# (from a worktree, call this script by its path in the main checkout)
here=$(cd "$(dirname "$0")" && pwd)
target="$here/.."
case "$1" in ''|lyrics|aesthetic|focus|start) ;; *) target=$(cd "$1" && pwd) || exit 1; shift ;; esac
(cd "$target" && npm run build >/dev/null) || exit 1
exec node "$here/bench.mjs" "$target" "$@"
