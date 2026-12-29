#!/usr/bin/env bash
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
python3 - "$ROOT" <<'PY'
import json, pathlib, sys
root=pathlib.Path(sys.argv[1])
meta=json.loads((root/'metadata.json').read_text())
assert meta['uuid']=='modern-overview@mykesarria'
assert isinstance(meta['version'], str) and meta['version']
assert meta['cinnamon-version'] == ['6.6', '6.8']
required=['extension.js','overview.js','overviewBridge.js','panelBridge.js','panelLauncher.js','activationController.js','appIcons.js','appUsage.js','appSearch.js','appActions.js','appCatalog.js','appContextMenu.js','appGrid.js','searchFiles.js','searchActions.js','searchPlaces.js','searchCalculator.js','searchResults.js','overviewBackdrop.js','workspaceSwipe.js','overviewScene.js','overviewKeyboard.js','windowContextMenu.js','windowClone.js','windowOverlay.js','workspace.js','workspacesView.js','constants.js','lifecycle.js','theme.js']
for name in required:
    assert (root/name).is_file(), name
assert 'var ActivationController' in (root/'activationController.js').read_text()
assert '[CMO][DND]' in (root/'workspacesView.js').read_text()
assert (root/'settings-schema.json').is_file()
schema=json.loads((root/'settings-schema.json').read_text())
assert schema['show-panel-apps-launcher']['widget']=='ScrollableSwitch'
assert schema['show-panel-apps-launcher']['default'] is False
assert schema['debug-logging']['widget'] == 'ScrollableSwitch'
assert schema['debug-logging']['default'] is False
assert schema['panel-launcher-panel-id'] == {'type':'generic','default':0}
assert schema['panel-launcher-zone'] == {'type':'generic','default':'left'}
assert schema['panel-launcher-order'] == {'type':'generic','default':-1}
assert not (root/'panel-applet').exists()
install=(root/'install.sh').read_text()
assert 'cp -a "$SRC/panel-applet' not in install
assert 'const Gtk = imports.gi.Gtk;' in (root/'windowClone.js').read_text()
print('metadata/module/runtime checks: PASS')
PY
for f in "$ROOT"/*.js "$ROOT"/tests/*.js; do node --check "$f" >/dev/null; done
# The suites are independent processes: run them at the same time (JOBS=1 for
# one by one) and show the output of any that fails.
LOGS="$(mktemp -d)"
trap 'rm -rf "$LOGS"' EXIT
export CMO_RUNTIME_ROOT="$ROOT"
run_suite() {
    case "$2" in *.py) runner=python3 ;; *) runner=node ;; esac
    if "$runner" "$1/$2" >"$3/$(basename "$2").log" 2>&1; then
        tail -n 1 "$3/$(basename "$2").log"
    else
        cat "$3/$(basename "$2").log" >&2
        echo "FAILED: $2" >&2
        return 1
    fi
}
export -f run_suite
SUITES=(
    tests/bridge-smoke.js
    tests/activation-smoke.js
    tests/ui-regressions.js
    tests/dnd-regressions.js
    tests/dnd-native-regressions.js
    tests/caret-regressions.js
    tests/keyboard-regressions.js
    tests/overview-workflow-regressions.js
    tests/performance-regressions.js
    tests/grid-performance-regressions.js
    tests/adaptive-regressions.js
    tests/theme-menu-regressions.js
    tests/grid-geometry-regressions.js
    tests/grid-catalog-regressions.js
    tests/grid-navigation-regressions.js
    tests/grid-search-refresh-regressions.js
    tests/fluidity-regressions.js
    tests/motion-regressions.js
    tests/window-search-regressions.js
    tests/window-layout-regressions.js
    tests/prepublish-regressions.js
    tests/architecture-regressions.js
    tests/spare-scene-regressions.js
    tests/overlay-reveal-regressions.js
    tests/dim-backdrop-regressions.js
    tests/soak-regressions.js
    tests/accessibility-scale-regressions.js
    tests/shadow-regressions.js
    tests/places-search-regressions.js
    tests/app-usage-regressions.js
    tests/panel-launcher-regressions.js
    tests/panel-menu-native-regressions.js
    tests/overview-preferences-regressions.js
    tests/audit-corrections-regressions.js
    tests/construction-regressions.js
    tests/overview-general-regressions.js
    tests/window-behavior-regressions.js
    tests/workspace-topology-regressions.js
    tests/search-values-regressions.js
    tests/search-async-regressions.js
    tests/search-interaction-regressions.js
    tests/locale-regressions.py
    tests/settings-widgets-regressions.py
    tests/settings-native-regressions.js
    tests/settings-values-regressions.js
)
printf '%s\n' "${SUITES[@]}" |
    xargs -P "${JOBS:-$(( ($(nproc) + 1) / 2 ))}" -I{} bash -c 'run_suite "$@"' _ "$ROOT" {} "$LOGS"
echo "JavaScript syntax + Node VM tests (simulated Cinnamon): PASS"
echo "Modern Overview TypeScript runtime validation: PASS"
