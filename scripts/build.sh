#!/usr/bin/env bash
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
TSC="$("$ROOT/scripts/resolve-tsc.sh")"
DIST="$ROOT/dist/modern-overview@mykesarria"
# Serialize publication, including concurrent npm test/build.
exec 9>"$ROOT/.build.lock"
flock 9
TMP="$(mktemp -d "$ROOT/.build.XXXXXX")"
cleanup() {
    if [[ -d "$TMP/previous" && ! -e "$DIST" ]]; then
        mv "$TMP/previous" "$DIST" || return
    fi
    rm -rf "$TMP"
}
trap cleanup EXIT

# Type-only exports isolate modules and check their real relationships.
# module: preserve emits CJS-compatible top-level vars and functions.
"$TSC" --project "$ROOT/tsconfig.json" --outDir "$TMP/runtime" --pretty false
python3 "$ROOT/scripts/check-module-exports.py" "$TMP/runtime"
python3 "$ROOT/scripts/translations.py" --output "$TMP/runtime/locale"
mkdir -p "$TMP/runtime/tests" "$(dirname "$DIST")"
cp "$ROOT/assets/metadata.json" "$TMP/runtime/metadata.json"
cp "$ROOT/assets/stylesheet.css" "$TMP/runtime/stylesheet.css"
cp -r "$ROOT/assets/shadows" "$TMP/runtime/shadows"
cp "$ROOT/assets/settings-schema.json" "$TMP/runtime/settings-schema.json"
cp "$ROOT/assets/settingsWidgets.py" "$TMP/runtime/settingsWidgets.py"
cp -a "$ROOT/tests/." "$TMP/runtime/tests/"
cp "$ROOT/runtime/install-runtime.sh" "$TMP/runtime/install.sh"
cp "$ROOT/runtime/uninstall-runtime.sh" "$TMP/runtime/uninstall.sh"
cp "$ROOT/runtime/validate-runtime.sh" "$TMP/runtime/validate-extension.sh"
cp "$ROOT/runtime/diagnose-runtime.sh" "$TMP/runtime/diagnose-extension.sh"
cp "$ROOT/runtime/README.md" "$TMP/runtime/README.md"
cp "$ROOT/runtime/ARCHITECTURE.md" "$TMP/runtime/ARCHITECTURE.md"
chmod +x "$TMP/runtime/install.sh" "$TMP/runtime/uninstall.sh" "$TMP/runtime/validate-extension.sh" "$TMP/runtime/diagnose-extension.sh"

# Preserve the complete previous runtime until compilation and assembly succeed.
if [[ -e "$DIST" ]]; then mv "$DIST" "$TMP/previous"; fi
mv "$TMP/runtime" "$DIST"
echo "TypeScript build -> $DIST"
