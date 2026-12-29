#!/usr/bin/env bash
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
OUT="${1:-$ROOT/releases}"
mkdir -p "$OUT"
OUT="$(cd "$OUT" && pwd)"
if [[ "$OUT" == "$ROOT" ]]; then
  echo "Choose a separate directory for package output" >&2
  exit 1
fi
"$ROOT/scripts/validate.sh" >/dev/null
VERSION="$(python3 -c 'import json, sys; print(json.load(open(sys.argv[1]))["version"])' "$ROOT/assets/metadata.json")"
UUID="modern-overview@mykesarria"
SRC_NAME="$UUID-$VERSION-source"
RUN_NAME="$UUID-$VERSION-runtime"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
mkdir -p "$TMP/$SRC_NAME" "$TMP/$RUN_NAME"
(
  cd "$ROOT/dist/$UUID"
  shopt -s nullglob
  rsync -aR --no-links *.{js,json,css,py,sh,md} shadows/*.png tests/*.{js,py,sh} \
    locale/*/LC_MESSAGES/"$UUID.mo" "$TMP/$RUN_NAME/"
)
(
  cd "$ROOT"
  shopt -s nullglob
  source_files=(.gitignore ARCHITECTURE.md CHANGELOG.md PERFORMANCE.md README.md TESTING.md
    package.json package-lock.json tsconfig.json install.sh uninstall.sh validate-extension.sh
    assets/*.{css,json,py} assets/shadows/*.png assets/spices/*.{md,png} docs/*.md docs/history/*.md
    po/*.{po,pot} runtime/*.{md,sh} scripts/*.{py,sh} src/*.ts tests/*.{js,py,sh}
    tools/*.{js,md,py,sh} types/*.d.ts)
  for notice in LICENSE LICENSE.md COPYING NOTICE; do
    if [[ -f "$notice" ]]; then source_files+=("$notice"); fi
  done
  rsync -aR --no-links "${source_files[@]}" "$TMP/$SRC_NAME/"
)
cp "$ROOT/LICENSE" "$TMP/$RUN_NAME/"
mkdir -p "$TMP/$SRC_NAME/dist"
cp -a "$TMP/$RUN_NAME" "$TMP/$SRC_NAME/dist/$UUID"
(
  cd "$TMP"
  python3 - "$SRC_NAME" "$RUN_NAME" "$OUT" <<'PY'
import pathlib, sys, zipfile
out = pathlib.Path(sys.argv[3])
for name in sys.argv[1:3]:
    root = pathlib.Path(name)
    with zipfile.ZipFile(out / (name + '.zip'), 'w', compression=zipfile.ZIP_DEFLATED) as archive:
        archive.write(root)
        for path in sorted(root.rglob('*')):
            archive.write(path)
PY
  tar -czf "$OUT/$SRC_NAME.tar.gz" "$SRC_NAME"
  tar -czf "$OUT/$RUN_NAME.tar.gz" "$RUN_NAME"
)
(
  cd "$OUT"
  sha256sum "$SRC_NAME.zip" "$SRC_NAME.tar.gz" "$RUN_NAME.zip" "$RUN_NAME.tar.gz" > "$UUID-$VERSION-SHA256SUMS.txt"
)
echo "Packages written to $OUT"
