#!/usr/bin/env bash
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
DIST="$ROOT/dist/modern-overview@mykesarria"
if [[ -d "$ROOT/node_modules/typescript" || -n "${CMO_TSC:-}" ]]; then
    "$ROOT/scripts/build.sh"
elif [[ ! -f "$DIST/extension.js" ]]; then
    echo "Generated runtime missing; building TypeScript sources first." >&2
    "$ROOT/scripts/build.sh"
else
    echo "Installing the bundled runtime. For source edits, install development dependencies and rebuild first."
fi
exec bash "$DIST/install.sh"
