# Modern Overview for Cinnamon — v20 alpha6 debug

This is an extension port of the **cinnamon-modern-overview v19** proof of
concept. The goal of v20 is to keep the Modern Overview behavior while making
installation reversible and avoiding any replacement of Cinnamon core files.

## Target

- Cinnamon **6.6.x**
- Prototype source base: Cinnamon **6.6.7**
- X11 is the reference backend from v19
- Wayland is not yet validated

This alpha deliberately targets the same Cinnamon generation as the supplied
v19 prototype. Porting to newer Cinnamon branches should be done through an
explicit compatibility pass rather than pretending that private shell APIs are
stable.

## What changed from v19

v19 replaced files in `/usr/share/cinnamon/js/ui/`. v20 alpha6 does not.

The extension owns its own copies of:

- `overview.js`
- `workspace.js`
- `workspacesView.js`
- `appGrid.js`
- `searchResults.js`

The former `panel.js` changes are implemented at runtime by `panelBridge.js`.
The former integration with `Main.overview` is implemented by
`overviewBridge.js`. Repeated Overview actions are interpreted by the
key-agnostic `activationController.js`.

No Cinnamon applet is included. The stock `scale@cinnamon.org` applet already
calls `Main.overview.toggle()`, and the bridge intentionally preserves that
object and redirects its behavior to Modern Overview while the extension is
enabled.

## Safety model

While enabled:

1. the stock `Main.overview` object remains alive and keeps its identity;
2. selected public methods/properties are temporarily delegated to the Modern
   Overview instance;
3. Modern Overview signals are forwarded through the stock object, preserving
   signal connections that other Cinnamon components created before extensions
   were loaded;
4. panel behavior is hooked only in memory;
5. `disable()` restores original method/property descriptors and destroys all
   extension-owned actors.

This means a Cinnamon package update cannot overwrite the extension's source,
and disabling/removing the extension does not require restoring Cinnamon core
JavaScript files.

## Important migration note from v19

**Restore the original Cinnamon files before enabling this extension.**
Do not run v19 core patches and v20 extension hooks at the same time.

If the v19 prototype was installed using the supplied tool, use its
`prototype/tools/restore-v19-backup.sh` first, then end the Cinnamon session
completely and sign in again.

The installer also checks for a few v19 markers in the system `overview.js` and
refuses to install if it detects them.

## Installation

From the extracted extension directory:

```bash
chmod +x install.sh
./install.sh
```

Then open:

**System Settings → Extensions → Modern Overview → Enable**

A full Cinnamon session restart is recommended for the first test after
migrating from v19, because the old prototype altered shell files in place.

The extension is installed to:

```text
~/.local/share/cinnamon/extensions/modern-overview@lhosty/
```

## Accessing the Overview

The stock Cinnamon **Scale/Overview applet** remains the panel button. No second
applet is required.

Other Cinnamon paths that resolve `Main.overview.show()`, `.hide()` or
`.toggle()` after extension activation are also routed through the bridge.

### Keyboard shortcuts and repeated activation

The extension intentionally owns **no global Overview keybinding**. It does not
reserve bare `Super`, inspect physical key symbols, or replace the shortcut
selected by the user. Cinnamon remains the single owner of the Overview/Scale
action and its user-configurable shortcut.

`activationController.js` works one level above the keyboard: it observes
repeated calls to the native Overview action after they reach
`Main.overview.toggle()`. Therefore the behavior is agnostic to whether the user
assigned `Super`, `Ctrl+Alt+Down`, another keyboard combination, or invoked the
same action through another Cinnamon component that calls `toggle()`.

The state machine is:

- Desktop → first activation: open **Workspaces/Windows** immediately.
- Desktop → second activation within **500 ms**: switch directly to **Apps**.
- Stable Workspaces/Search → one activation: wait **300 ms**, then close if no
  second activation arrives.
- Stable Workspaces/Search → second activation within that 300 ms window:
  switch to **Apps** instead of closing.
- Apps → one activation: return immediately to **Workspaces/Windows**.

The stock Scale applet and Cinnamon hot corners already call
`Main.overview.toggle()` on Cinnamon 6.6.x, so they continue to use the same
implementation. Callers that deliberately use `show()` or `showAppGrid()` keep
idempotent explicit-show semantics and do not participate in double-activation
detection.

## Uninstall

First disable **Modern Overview** in Cinnamon Extensions. Then run:

```bash
./uninstall.sh
```

or remove:

```text
~/.local/share/cinnamon/extensions/modern-overview@lhosty/
```

No files under `/usr/share/cinnamon` are touched by installation or removal.

## Validation status

The package includes `validate-extension.sh`. It checks:

- JSON metadata;
- JavaScript syntax using Node when available;
- UUID/folder consistency;
- accidental imports of the replaced Cinnamon Overview modules;
- presence of the runtime bridge modules;
- expected public Modern Overview methods used by the facade.

The original v19 UI implementation had its own validation suite. The new v20
runtime bridge should be retested after a full logout/login on Cinnamon 6.6.9.
The build environment used to create alpha6 does not provide a running Cinnamon
shell/GJS session, so this should be treated as an **installable engineering
alpha**, not as a runtime-certified release.

## Debugging

Cinnamon logs extension failures. Depending on the distribution/session, useful
commands include:

```bash
journalctl --user -f | grep -i cinnamon
```

or Cinnamon's Looking Glass / Melange.

If alpha6 fails to load, disable the extension. The stock `Main.overview` and
panel methods are restored by the extension lifecycle; the package does not
patch the Cinnamon installation.

## Alpha4 debug/safety changes

- Adds `[CMO]` runtime traces for Overview bridge and activation state-machine calls.
- Avoids `Clutter.Actor.raise()` when window clones are temporarily reparented; only true siblings are restacked.
- Prevents non-finite/NaN scroll-adjustment writes during workspace swipes.
- Releases search-entry keyboard focus before hide/destroy and keeps cursor positions within text bounds.
- Fixes `global.logError()` calls so the exception object is passed as the first argument.

For live diagnostics on Linux Mint/Cinnamon, use:

```bash
tail -n 0 -F ~/.xsession-errors | grep --line-buffered -E '\[CMO\]|CRITICAL|JS ERROR|WARNING'
```


The native Cinnamon keyboard path is intentionally action-aware but key-agnostic. Cinnamon 6.6.x invokes `Main.overview.toggle()` for the first `switch-to-workspace-down` activation; while the modal grab is active, its stage handler routes a repeated activation as `Main.overview.hide()`. Alpha4 detects that current `Meta.KeyBindingAction.WORKSPACE_DOWN` event and reroutes that `hide()` call into the same activation state machine. Rebinding the Cinnamon Overview action therefore does not require any key name in this extension.


## Alpha 5 debug notes

- Keeps the alpha4 activation/double-activation state machine unchanged; logs from Cinnamon 6.6.9 confirm `double activation -> apps`.
- Hardens window drag-and-drop between workspaces. While DND is active, `St.Adjustment.value` is synchronized directly with finite/clamped values instead of using an easing transition.
- Skips workspace clone restacking while the dragged actor is temporarily reparented and performs one clean restack when DND ends.
- Adds `[CMO][DND]` diagnostics for adjustment synchronization/recovery.


## Alpha 6 debug notes

- Keeps the alpha5 DND and activation behavior unchanged.
- Confirms from Cinnamon 6.6.9 runtime logs that the previous `NaN` adjustment error no longer occurs during window DND across workspaces.
- Replaces the unsupported comma-separated search-results `box-shadow` with one St-compatible shadow value, eliminating `parse_shadow_property: default case` warnings.
- Hardens the search `Clutter.Text` caret lifecycle: explicit single-line mode, hidden caret while unfocused, and clamped cursor/selection positions after text/focus changes to avoid Pango cursor-position criticals.
