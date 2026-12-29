#!/usr/bin/env bash
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
export CMO_TSC="$("$ROOT/scripts/resolve-tsc.sh")"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
# Exercise paths with spaces as well as publication after a compiler failure.
PROJECT="$TMP/source tree"
mkdir -p "$PROJECT"
cp -a "$ROOT/src" "$ROOT/types" "$ROOT/assets" "$ROOT/po" "$ROOT/runtime" "$ROOT/scripts" "$ROOT/tests" "$ROOT/tsconfig.json" "$PROJECT/"
bash "$PROJECT/scripts/build.sh" >/dev/null
cp -a "$PROJECT/dist" "$TMP/expected"
printf '\nconst invalidBuildProbe: number = "must fail";\n' >> "$PROJECT/src/constants.ts"
if bash "$PROJECT/scripts/build.sh" >"$TMP/failure.log" 2>&1; then
    echo "Build accepted an invalid TypeScript source" >&2
    exit 1
fi
if ! grep -q 'TS2322' "$TMP/failure.log"; then
    cat "$TMP/failure.log" >&2
    exit 1
fi
diff -qr "$TMP/expected" "$PROJECT/dist"
cp "$ROOT/src/constants.ts" "$PROJECT/src/constants.ts"
python3 - "$PROJECT/po/pt_BR.po" <<'PY'
import pathlib, sys
path = pathlib.Path(sys.argv[1])
text = path.read_text()
assert 'msgstr "Janela %d"' in text
path.write_text(text.replace('msgstr "Janela %d"', 'msgstr "Janela %s"'))
PY
if bash "$PROJECT/scripts/build.sh" >"$TMP/failure.log" 2>&1; then
    echo "Build accepted a broken translation placeholder" >&2
    exit 1
fi
if ! grep -q 'placeholders differ' "$TMP/failure.log"; then
    cat "$TMP/failure.log" >&2
    exit 1
fi
diff -qr "$TMP/expected" "$PROJECT/dist"
cp "$ROOT/po/pt_BR.po" "$PROJECT/po/pt_BR.po"
python3 - "$PROJECT/src/constants.ts" <<'PY'
import pathlib, sys
path = pathlib.Path(sys.argv[1])
text = path.read_text()
assert 'var initTranslations = function initTranslations' in text
path.write_text(text.replace('var initTranslations = function initTranslations', 'function initTranslations'))
PY
if bash "$PROJECT/scripts/build.sh" >"$TMP/failure.log" 2>&1; then
    echo "Build accepted a public binding outside the CJS source policy" >&2
    exit 1
fi
if ! grep -q 'public initTranslations must use an explicit var binding' "$TMP/failure.log"; then
    cat "$TMP/failure.log" >&2
    exit 1
fi
diff -qr "$TMP/expected" "$PROJECT/dist"

# A self-validating runtime archive may contain tests, but installing it must
# copy only Cinnamon runtime modules/assets into the user extension directory.
INSTALL_HOME="$TMP/install-home"
mkdir -p "$INSTALL_HOME"
HOME="$INSTALL_HOME" bash "$PROJECT/dist/modern-overview@mykesarria/install.sh" >/dev/null
INSTALLED="$INSTALL_HOME/.local/share/cinnamon/extensions/modern-overview@mykesarria"
for required in extension.js overview.js windowContextMenu.js windowClone.js windowOverlay.js workspace.js workspacesView.js appIcons.js appUsage.js appSearch.js appActions.js appCatalog.js appContextMenu.js appGrid.js searchFiles.js searchActions.js searchPlaces.js searchCalculator.js searchResults.js overviewBackdrop.js workspaceSwipe.js overviewScene.js overviewKeyboard.js lifecycle.js metadata.json settings-schema.json stylesheet.css shadows/menu.png; do
    [[ -f "$INSTALLED/$required" ]] || {
        echo "Runtime installer omitted required file: $required" >&2
        exit 1
    }
done
for development_only in tests validate-extension.sh diagnose-extension.sh README.md ARCHITECTURE.md module-exports.json install.sh uninstall.sh; do
    [[ ! -e "$INSTALLED/$development_only" ]] || {
        echo "Runtime installer copied development-only payload: $development_only" >&2
        exit 1
    }
done
echo "Runtime install manifest excludes validation/development payload: PASS"

if compgen -G "$PROJECT/.build.*/" >/dev/null; then
    echo "Build left a staging directory behind" >&2
    exit 1
fi
echo "Failed-build preservation (TypeScript, gettext and CJS bindings) and paths with spaces: PASS"
