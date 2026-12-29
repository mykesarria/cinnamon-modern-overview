#!/usr/bin/env bash
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

# Maintainer-only escape hatch for isolated/offline verification. Normal project
# usage intentionally requires the local compiler installed from package.json.
if [[ -n "${CMO_TSC:-}" ]]; then
    if [[ -x "$CMO_TSC" ]]; then
        printf '%s\n' "$CMO_TSC"
        exit 0
    fi
    echo "CMO_TSC does not point to an executable compiler: $CMO_TSC" >&2
    exit 1
fi

if [[ -x "$ROOT/node_modules/.bin/tsc" ]]; then
    printf '%s\n' "$ROOT/node_modules/.bin/tsc"
    exit 0
fi

echo "Local TypeScript compiler not found. Run: npm install" >&2
echo "Modern Overview intentionally follows the latest stable TypeScript from package.json." >&2
exit 1
