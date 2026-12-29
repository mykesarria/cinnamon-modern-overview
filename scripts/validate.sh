#!/usr/bin/env bash
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
# shellcheck source=/dev/null
source "$ROOT/scripts/module-policy.sh"

python3 - "$ROOT" <<'PY'
import json, pathlib, re, sys
root = pathlib.Path(sys.argv[1])
package = json.loads((root / 'package.json').read_text())
lock = json.loads((root / 'package-lock.json').read_text())
metadata = json.loads((root / 'assets/metadata.json').read_text())
version = package['version']
assert version == lock['version'] == lock['packages']['']['version'] == metadata['version']
print('Source/package version consistency: PASS')

# SemVer 2.0.0 grammar. Numeric identifiers in the core and prerelease
# segments may not contain leading zeroes; build metadata is deliberately
# excluded from precedence and therefore only needs identifier validation.
semver = re.compile(
    r'^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)'
    r'(?:-((?:0|[1-9][0-9]*|[0-9]*[A-Za-z-][0-9A-Za-z-]*)'
    r'(?:\.(?:0|[1-9][0-9]*|[0-9]*[A-Za-z-][0-9A-Za-z-]*))*))?'
    r'(?:\+([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?$'
)
if semver.fullmatch(version) is None:
    raise SystemExit(f'Invalid Semantic Versioning 2.0.0 version: {version}')
# Keep the gate honest about the two leading-zero cases most likely to appear
# in future alpha numbering or manual release edits.
for invalid in ('01.0.0', '0.20.0-alpha.052', '0.20', '0.20.0-alpha..52'):
    assert semver.fullmatch(invalid) is None, invalid
for valid in ('0.20.0-alpha.52', '0.20.0-rc.1', '0.20.0', '1.0.0+build.7'):
    assert semver.fullmatch(valid) is not None, valid
print(f'SemVer 2.0.0 version gate: PASS ({version})')
PY

"$ROOT/scripts/typecheck.sh"
"$ROOT/scripts/build.sh"
"$ROOT/dist/modern-overview@mykesarria/validate-extension.sh"

# Apply the policy to every source file, including modules added in the future.
for source in "$ROOT"/src/*.ts; do
    module="$(basename "${source%.ts}")"
    if ! cmo_is_strict_module "$module"; then
        echo "Module missing from the strict inventory: $module" >&2
        exit 1
    fi
done
if grep -n -E '\bany\b|@ts-(ignore|nocheck|expect-error)' "$ROOT"/src/*.ts "$ROOT"/types/*.d.ts; then
    echo "Permissive types or compiler suppressions found in source contracts" >&2
    exit 1
fi
echo "Strict-module explicit-any guard: PASS"

# Guard against accidental Node/CommonJS/ESM runtime output.
if grep -R -n -E '(^|[^A-Za-z])(require\(|module\.exports|exports\.|^export |^import )' "$ROOT/dist/modern-overview@mykesarria"/*.js; then
    echo "Incompatible module syntax found in Cinnamon runtime" >&2
    exit 1
fi
echo "CJS module-compatibility guard: PASS"

# Security policy: user text may become argv items or an encoded URI, but it
# must never be interpreted by a shell or dynamic JavaScript evaluator. This
# is a zero-runtime-cost publication gate and keeps the extension aligned with
# Mint's conservative security model.
if grep -R -n -E 'spawnCommandLine|spawn_command_line|\beval\(|new[[:space:]]+Function' "$ROOT"/src; then
    echo "Unsafe shell-string or dynamic-eval execution found in runtime source" >&2
    exit 1
fi
echo "Shell-string/dynamic-eval security guard: PASS"

# The remaining gates only read the build (build-integrity.sh works on its own
# copy), so they run at the same time.
LOGS="$(mktemp -d)"
trap 'rm -rf "$LOGS"' EXIT
export CMO_RUNTIME_ROOT="$ROOT/dist/modern-overview@mykesarria"
declare -A GATES=()
gate() {
    local name="$1"; shift
    "$@" >"$LOGS/$name.log" 2>&1 &
    GATES[$name]=$!
}
if command -v cjs >/dev/null || command -v gjs >/dev/null; then
    gate native-modules bash "$ROOT/scripts/test-native-modules.sh"
    gate locale-native env -u CMO_RUNTIME_ROOT python3 "$ROOT/tests/locale-regressions.py" --native
else
    echo "Native CJS module evaluation: SKIP (cjs/gjs unavailable)"
fi
# Tests and native tools reach the extension through tests/access.js.
gate access-policy node "$ROOT/tests/access-policy.js"
gate build-integrity env -u CMO_RUNTIME_ROOT bash "$ROOT/tests/build-integrity.sh"
for name in distribution-regressions installer-locale-regressions review-regressions \
    clone-motion-benchmark performance-measurement-regressions; do
    gate "$name" env -u CMO_RUNTIME_ROOT python3 "$ROOT/tests/$name.py"
done
failed=0
for name in "${!GATES[@]}"; do
    if wait "${GATES[$name]}"; then
        tail -n 3 "$LOGS/$name.log"
    else
        cat "$LOGS/$name.log" >&2
        echo "FAILED: $name" >&2
        failed=1
    fi
done
exit "$failed"
