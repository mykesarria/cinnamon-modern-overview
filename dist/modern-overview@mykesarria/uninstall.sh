#!/usr/bin/env bash
set -euo pipefail
UUID="modern-overview@mykesarria"
DEST="$HOME/.local/share/cinnamon/extensions/$UUID"
mkdir -p "$(dirname "$DEST")"
exec 9>"${DEST}.install.lock"
flock 9
# Let Cinnamon finish releasing the running extension before deleting its files.
python3 - "$UUID" <<'PY'
import os
import sys
try:
    from gi.repository import Gio, GLib
except ImportError:
    raise SystemExit('Cannot verify Cinnamon state: Python GObject introspection is unavailable.')

uuid, = sys.argv[1:]
schema_source = Gio.SettingsSchemaSource.get_default()
if schema_source is None or schema_source.lookup('org.cinnamon', True) is None:
    raise SystemExit(0)

settings = Gio.Settings.new('org.cinnamon')
deactivate = 'Disable Modern Overview in System Settings → Extensions, then run uninstall again.'
if any(value.lstrip('!') == uuid for value in settings.get_strv('enabled-extensions')):
    raise SystemExit(deactivate)

runtime_dir = os.environ.get('XDG_RUNTIME_DIR')
if (os.environ.get('DBUS_SESSION_BUS_ADDRESS') or os.environ.get('DISPLAY') or
        os.environ.get('WAYLAND_DISPLAY') or (runtime_dir and os.path.exists(os.path.join(runtime_dir, 'bus')))):
    try:
        bus = Gio.bus_get_sync(Gio.BusType.SESSION, None)
        running, = bus.call_sync('org.Cinnamon', '/org/Cinnamon', 'org.Cinnamon',
                                 'GetRunningXletUUIDs', GLib.Variant('(s)', ('extension',)),
                                 GLib.VariantType.new('(as)'), Gio.DBusCallFlags.NO_AUTO_START,
                                 2000, None).unpack()
    except GLib.Error as error:
        if not any(error.matches(Gio.dbus_error_quark(), code) for code in
                   (Gio.DBusError.NAME_HAS_NO_OWNER, Gio.DBusError.SERVICE_UNKNOWN)):
            raise SystemExit(f'Cannot verify Cinnamon state. {deactivate}\n{error.message}')
    else:
        if uuid in running:
            raise SystemExit(deactivate)
PY
rm -rf "$DEST"
for catalog in "$HOME"/.local/share/locale/*/LC_MESSAGES/"$UUID.mo"; do
    if [[ -f "$catalog" ]]; then rm -f "$catalog"; fi
done
# The usage history is personal and useless without the extension. Preferences
# stay for a reinstallation. A relative XDG_CACHE_HOME is invalid; GLib ignores it.
CACHE="${XDG_CACHE_HOME:-}"
[[ "$CACHE" == /* ]] || CACHE="$HOME/.cache"
rm -f -- "$CACHE/$UUID/app-usage.json"
rmdir -- "$CACHE/$UUID" 2>/dev/null || true
echo "Removed Modern Overview from: $DEST"
echo "No /usr/share/cinnamon files were modified."
