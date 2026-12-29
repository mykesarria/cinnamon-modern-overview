#!/usr/bin/env bash
set -u

OUT="${1:-modern-overview-diagnostics-$(date +%Y%m%d-%H%M%S).txt}"
TMP="$(mktemp -- "${OUT}.tmp.XXXXXX")" || exit 1
trap 'rm -f -- "$TMP"' EXIT

section() {
    printf '\n===== %s =====\n' "$1" >> "$TMP"
}
run() {
    printf '$ %s\n' "$*" >> "$TMP"
    "$@" >> "$TMP" 2>&1 || true
}
gsetting() {
    schema="$1"; key="$2"
    if command -v gsettings >/dev/null 2>&1 && \
       gsettings list-keys "$schema" 2>/dev/null | grep -Fxq "$key"; then
        printf '%s %s = ' "$schema" "$key" >> "$TMP"
        gsettings get "$schema" "$key" >> "$TMP" 2>&1 || true
    fi
}

: > "$TMP"
printf 'Modern Overview diagnostics\n' >> "$TMP"
printf 'Generated: %s\n' "$(date --iso-8601=seconds 2>/dev/null || date)" >> "$TMP"
printf 'Review before sharing: matching session log lines are copied verbatim and may contain personal details.\n' >> "$TMP"

section "Session"
printf 'XDG_SESSION_TYPE=%s\n' "${XDG_SESSION_TYPE:-unknown}" >> "$TMP"
printf 'XDG_CURRENT_DESKTOP=%s\n' "${XDG_CURRENT_DESKTOP:-unknown}" >> "$TMP"
printf 'DESKTOP_SESSION=%s\n' "${DESKTOP_SESSION:-unknown}" >> "$TMP"
run uname -srmo
command -v cinnamon >/dev/null 2>&1 && run cinnamon --version
command -v muffin >/dev/null 2>&1 && run muffin --version
if command -v dpkg-query >/dev/null 2>&1; then
    run dpkg-query -W -f='${Package} ${Version}\n' cinnamon muffin cinnamon-common cjs
fi

section "Graphics and monitors"
if command -v lspci >/dev/null 2>&1; then
    lspci -nnk 2>/dev/null | grep -A3 -E 'VGA compatible controller|3D controller|Display controller' >> "$TMP" || true
fi
if command -v xrandr >/dev/null 2>&1 && [[ "${XDG_SESSION_TYPE:-}" == "x11" ]]; then
    run xrandr --query
fi

section "Cinnamon display and panel settings"
gsetting org.cinnamon desktop-effects
gsetting org.cinnamon enable-vfade
gsetting org.cinnamon enabled-extensions
gsetting org.cinnamon panels-enabled
gsetting org.cinnamon panels-height
gsetting org.cinnamon panels-autohide
gsetting org.cinnamon panels-show-delay
gsetting org.cinnamon panels-hide-delay
gsetting org.cinnamon.desktop.interface scaling-factor
gsetting org.cinnamon.desktop.interface text-scaling-factor
gsetting org.cinnamon.desktop.interface gtk-theme
gsetting org.cinnamon.desktop.interface icon-theme
gsetting org.cinnamon.muffin experimental-features

section "Installed Modern Overview metadata"
EXT="$HOME/.local/share/cinnamon/extensions/modern-overview@mykesarria"
if [[ -f "$EXT/metadata.json" ]]; then
    run cat "$EXT/metadata.json"
else
    printf 'Extension metadata not found at %s\n' "$EXT/metadata.json" >> "$TMP"
fi

section "Recent Modern Overview log entries"
LOG_PATTERN='\[CMO\]|modern-overview@mykesarria|Modern Overview|AppGrid|SearchResults|Overview (app |window drop |workspace |scroll adjustment)'
for log in .xsession-errors .xsession-errors.old; do
    if [[ -f "$HOME/$log" ]]; then
        printf '%s\n' "-- ~/$log Overview tail --" >> "$TMP"
        grep -E "$LOG_PATTERN" "$HOME/$log" 2>/dev/null | tail -n 250 >> "$TMP" || true
    fi
done
if command -v journalctl >/dev/null 2>&1; then
    printf '%s\n' '-- user journal Overview tail --' >> "$TMP"
    journalctl --user -b --no-pager 2>/dev/null | grep -E "$LOG_PATTERN" | tail -n 250 >> "$TMP" || true
fi

mv -T -- "$TMP" "$OUT" || exit 1
trap - EXIT
printf 'Diagnostics written to: %s\n' "$OUT"
