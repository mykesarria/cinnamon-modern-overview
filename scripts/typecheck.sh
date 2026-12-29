#!/usr/bin/env bash
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
TSC="$("$ROOT/scripts/resolve-tsc.sh")"
"$TSC" --project "$ROOT/tsconfig.json" --noEmit --pretty false
echo "TypeScript strict project and module contracts: PASS"
