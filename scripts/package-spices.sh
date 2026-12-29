#!/usr/bin/env bash
# Lay the extension out as linuxmint/cinnamon-spices-extensions expects it and
# check the rules of its validate-spice script. Run scripts/validate.sh first.
# Usage: scripts/package-spices.sh [output directory]
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
UUID="modern-overview@mykesarria"
OUT="${1:-$ROOT/releases/spices}"
SPICE="$OUT/$UUID"
FILES="$SPICE/files/$UUID"
"$ROOT/scripts/build.sh" >/dev/null
rm -rf "$SPICE"
mkdir -p "$FILES/po"
# The runtime alone: no tests, installer, developer documents or compiled
# translations. Spices compiles po/ on the user's computer.
for source in "$ROOT"/src/*.ts; do
  cp "$ROOT/dist/$UUID/$(basename "${source%.ts}").js" "$FILES/"
done
cp "$ROOT"/assets/{metadata.json,settings-schema.json,settingsWidgets.py,stylesheet.css} "$FILES/"
cp -r "$ROOT/assets/shadows" "$FILES/"
cp "$ROOT"/po/*.po "$ROOT/po/$UUID.pot" "$FILES/po/"
cp "$ROOT/assets/spices/icon.png" "$ROOT/LICENSE" "$FILES/"
cp "$ROOT/assets/spices/README.md" "$SPICE/"
if [[ -f "$ROOT/assets/spices/screenshot.png" ]]; then cp "$ROOT/assets/spices/screenshot.png" "$SPICE/"; fi
printf '{\n    "author": "mykesarria"\n}\n' >"$SPICE/info.json"
python3 "$ROOT/tests/spices-layout.py" "$SPICE"
echo "Spices layout: $SPICE"
