#!/usr/bin/env bash
# The simulated-runtime tests of scripts/test.sh, run at the same time: a quick
# answer while editing. scripts/validate.sh stays the complete gate.
# Usage: scripts/check-fast.sh [name part...]   (JOBS=n limits the parallelism)
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
"$ROOT/scripts/build.sh" >/dev/null
export CMO_RUNTIME_ROOT="$ROOT/dist/modern-overview@mykesarria"
LOGS="$(mktemp -d)"
trap 'rm -rf "$LOGS"' EXIT
mapfile -t tests < <(sed -n 's/.*\$ROOT\/tests\/\([A-Za-z0-9.-]*\.\(js\|py\)\)".*/\1/p' "$ROOT/scripts/test.sh" | sort -u)
if (( $# )); then
  pattern="$(IFS='|'; echo "$*")"
  mapfile -t tests < <(printf '%s\n' "${tests[@]}" | grep -E "$pattern")
fi
run_one() {
  case "$2" in *.py) runner=python3 ;; *) runner=node ;; esac
  if ! "$runner" "$1/tests/$2" >"$3/$2.log" 2>&1; then
    { echo "FAIL $2"; grep -v '^PASS\|^    at ' "$3/$2.log" | head -40; } >"$3/$2.failed"
  fi
}
export -f run_one
printf '%s\n' "${tests[@]}" | xargs -P "${JOBS:-$(( $(nproc) / 2 ))}" -I{} bash -c 'run_one "$@"' _ "$ROOT" {} "$LOGS"
shopt -s nullglob
failed=("$LOGS"/*.failed)
if (( ${#failed[@]} )); then cat "${failed[@]}"; echo "${#failed[@]} of ${#tests[@]} test files failed"; exit 1; fi
echo "${#tests[@]} test files: PASS"
