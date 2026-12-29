#!/usr/bin/env bash
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
if command -v cjs >/dev/null; then
    CMO_JS_ENGINE=cjs
else
    CMO_JS_ENGINE=gjs
fi
LANGUAGE=pt_BR LC_ALL=pt_BR.UTF-8 "$CMO_JS_ENGINE" "$ROOT/tests/module-exports-native.js" "$ROOT/dist/modern-overview@mykesarria"

"$CMO_JS_ENGINE" "$ROOT/tests/extension-compatibility-native.js" "$ROOT/dist/modern-overview@mykesarria"
