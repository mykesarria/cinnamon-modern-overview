# Search start and missing-icon correction - alpha20-search-icon1

This revision follows alpha19-fluidity1 and targets two native-session reports: a short stall when the first search character is entered, and an application tile whose themed icon resolves to no installed image.

## Search-start hot path

Search result construction now runs from a `GLib.PRIORITY_LOW` idle. Switching into Search, updating the entry and scheduling Clutter redraw therefore happen before the work that creates result labels/icons and binds their theme state. Enter and explicit result navigation still flush the newest queued query synchronously, so this scheduling change does not make activation operate on stale text.

The app catalog is refreshed once when a search session begins instead of being copied again for every character. Application relevance scoring is now metadata-only: it no longer calls `get_n_windows()` for every matching application merely to add a small running-state bonus. A 600-entry synthetic broad query (`application`) previously caused 599 live application/window-state probes per rendered query and now causes zero. In the same Node harness, 200 scoring calls fell from about 168 ms to about 150 ms. Those timings are JavaScript harness timings only; they are not Cinnamon frame time or a native latency claim.

Existing row reuse, coalesced query rendering, cooperative recent-file scanning and cancellation are retained.

## Missing themed application icons

`Cinnamon.App.create_icon_texture()` can return an `St.Icon` backed by a themed icon name even when none of that `GThemedIcon`'s candidate names exist in the active GTK icon theme. Such an actor has geometry but paints no application image, matching the blank tile seen in the supplied screenshot.

Before placing a Cinnamon-created `St.Icon`, the extension now checks themed candidate names with `Gtk.IconTheme.lookup_icon()`. If none resolve, it disposes the unparented blank actor and substitutes the standard full-color `application-x-executable` icon. Non-themed `GIcon` implementations are left to St/Cinnamon, and introspection failures preserve Cinnamon's original actor rather than forcing a false fallback.

The same helper serves the application Grid and application search results, so the fallback is consistent in both surfaces.

## Automated validation

Five alpha20 regressions were added:

- first search schedules result construction at low main-loop priority;
- one search session does not refresh/copy the app catalog per character;
- the app-search hot path performs no live window-state reads;
- a missing themed icon is replaced by the generic full-color application icon;
- a valid themed icon remains untouched.

The complete simulated suite now passes 130 UI/interaction scenarios, plus activation/bridge smoke tests and six gettext catalogs. Strict TypeScript also passes. These tests model behavior and work counts; final confirmation of frame pacing and the screenshot-specific application icon requires the user's Cinnamon session.
