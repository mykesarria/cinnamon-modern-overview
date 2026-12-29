#!/usr/bin/env bash
set -euo pipefail
UUID="modern-overview@mykesarria"
SRC="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
DEST="$HOME/.local/share/cinnamon/extensions/$UUID"
if [[ "$SRC" == "$DEST" ]]; then
    echo "This is already the installed extension. Install updates from an extracted runtime package." >&2
    exit 1
fi
mkdir -p "$(dirname "$DEST")"
exec 9>"${DEST}.install.lock"
flock 9
for name in extension.js overview.js overviewBridge.js panelBridge.js panelLauncher.js activationController.js appIcons.js appUsage.js appSearch.js appActions.js appCatalog.js appContextMenu.js appGrid.js searchFiles.js searchActions.js searchPlaces.js searchCalculator.js searchResults.js overviewBackdrop.js workspaceSwipe.js overviewScene.js overviewKeyboard.js windowContextMenu.js windowClone.js windowOverlay.js workspace.js workspacesView.js constants.js lifecycle.js theme.js metadata.json settings-schema.json settingsWidgets.py stylesheet.css shadows/menu.png; do
    [[ -f "$SRC/$name" ]] || {
        echo "Runtime package is missing required file: $name" >&2
        exit 1
    }
done
# Named here and created once cleanup() is armed, so that an interruption leaves
# neither behind. The lock keeps other installers out.
STAGE="${DEST}.stage.$$"
BACKUP="${DEST}.backup.$$"
COMMITTED=false
LOCALE_TARGETS=()
cleanup() {
    # Nothing stops the way back, neither here nor in the commands it runs.
    trap '' HUP INT TERM
    if [[ "$COMMITTED" == false ]]; then
        for ((i=0; i<${#LOCALE_TARGETS[@]}; i++)); do
            if [[ -e "$BACKUP/catalog.$i" || -L "$BACKUP/catalog.$i" ]]; then
                mv -T -- "$BACKUP/catalog.$i" "${LOCALE_TARGETS[i]}" || return
            else
                rm -f -- "${LOCALE_TARGETS[i]}" || return
            fi
        done
        if [[ -d "$BACKUP/previous" && ! -e "$DEST" ]]; then
            mv "$BACKUP/previous" "$DEST" || return
        fi
    fi
    rm -rf "$STAGE" "$BACKUP"
}
trap cleanup EXIT
# With its own handler, a signal waits for the running copy to end: cleaning up
# under it left the file that it was still writing.
interrupted() {
    cleanup
    trap - EXIT
    exit "$1"
}
trap 'interrupted 129' HUP
trap 'interrupted 130' INT
trap 'interrupted 143' TERM
mkdir -m 700 "$STAGE" "$BACKUP"

# Install only files Cinnamon executes or reads at runtime.  The distributable
# intentionally keeps tests and validation tools so a downloaded archive can be
# audited before installation, but those development files do not belong in
# ~/.local/share/cinnamon/extensions and are never loaded by Cinnamon.
for file in "$SRC"/*.js; do
    [[ -f "$file" ]] || continue
    cp -a "$file" "$STAGE/"
done
for name in metadata.json settings-schema.json settingsWidgets.py stylesheet.css; do
    cp -a "$SRC/$name" "$STAGE/$name"
done
cp -a "$SRC/shadows" "$STAGE/shadows"
if [[ -d "$SRC/locale" ]]; then
    cp -a "$SRC/locale" "$STAGE/locale"
fi

# Cinnamon's extension manager also looks up metadata in the user locale tree.
for catalog in "$SRC"/locale/*/LC_MESSAGES/"$UUID.mo"; do
    [[ -f "$catalog" ]] || continue
    relative="${catalog#"$SRC/locale/"}"
    target="$HOME/.local/share/locale/$relative"
    mkdir -p "$(dirname "$target")"
    index=${#LOCALE_TARGETS[@]}
    if [[ -e "$target" || -L "$target" ]]; then
        cp -a "$target" "$BACKUP/catalog.$index"
    fi
    LOCALE_TARGETS+=("$target")
    cp "$catalog" "$BACKUP/catalog-new.$index"
    mv -T -- "$BACKUP/catalog-new.$index" "$target"
done

# Publish only after every copy succeeds; restore the previous version if the
# final move fails. Staging beside DEST keeps the directory moves on one disk.
if [[ -e "$DEST" ]]; then
    mv "$DEST" "$BACKUP/previous"
fi
mv -T -- "$STAGE" "$DEST"
COMMITTED=true

echo "Installed Modern Overview to: $DEST"
echo "Only runtime modules/assets were installed; bundled tests stay in the extracted package."
echo "Enable it in System Settings -> Extensions -> Modern Overview."
echo "After an update, log out and log in before enabling it so Cinnamon reloads every module."
echo "No /usr/share/cinnamon files were modified."
