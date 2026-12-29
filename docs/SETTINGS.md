# Settings

System Settings → Extensions → Modern Overview → the gear button. The window has three pages: **Overview**, **Panel shortcut** and **Diagnostics**. Changes apply at once; durations apply from the next transition.

## Animations

| Option | Default | Range | Notes |
| --- | --- | --- | --- |
| Enable Overview animations | on | | Off removes the motion and the shadows of Overview only: views, menus, workspace changes, focus feedback and the return of a dragged window. Cinnamon's other animations do not change. |
| Window opening animation duration | 260 ms | 100–600 | Background and controls follow it |
| Window closing animation duration | 240 ms | 100–600 | |
| Empty desktop opening animation duration | 260 ms | 100–600 | For a workspace without windows. Does not affect Applications or Search. |
| Empty desktop closing animation duration | 210 ms | 100–600 | |
| Delay before opening Overview | 0 ms | 0–1000 | Only for the pointer (hot corner, panel button). The keyboard shortcut always opens at once. |

## Privacy

**Blur window previews for privacy** (off) blurs the content of the previews and their dialogs, and keeps titles, icons and buttons readable. **Blur intensity** goes from 1 to 10 (4). Low levels can leave content recognizable. The windows on the desktop are not blurred. The blur runs on the graphics card, so it can cost more on weak hardware.

## Search

| Option | Default | Notes |
| --- | --- | --- |
| Search files in the home folder | on | Names of files and folders only, never their content. The scan is limited in time and starts with recent documents, so on a large folder the list can be incomplete. |
| Rank applications by how often you use them | on | The history stays in `~/.cache/modern-overview@mykesarria` and is deleted when you turn this off. |
| Offer a web search result | on | The text leaves the computer only when you choose that result. With this off, addresses you type (`https://…`, `localhost`, IP numbers) still open. |
| Web search engine | Google | Also DuckDuckGo, Bing, Startpage, Ecosia and Brave Search |

Small typing mistakes such as "firfox" still find the application. Places (home folders, Trash, file manager bookmarks, mounted drives) are found without scanning the disk.

## Older computers

- **Lightweight mode for older hardware** (off) uses a solid background instead of the wallpaper, removes shadows and the zoom under the pointer, and simplifies the motion of covered windows.
- **Show window previews during animations** (on) belongs to lightweight mode: when off, plain rectangles stand in for the windows while Overview opens and closes.

## Panel shortcut

**Show Applications button on the panel** (off) adds a button that opens Applications. **Use a custom icon and size** lets you choose the icon and a size from 16 to 96.

## Diagnostics

**Enable debug logging** (off) writes details to the session log. Turn it on only to report a problem.

## Shortcut, hot corners and Expo

- The Overview shortcut is the one of Cinnamon (System Settings → Keyboard → Shortcuts). Once opens Windows; twice within half a second opens Applications. From Applications, once more goes back to Windows, and again closes.
- Modern Overview replaces the window selection of Cinnamon, "Show all windows" in System Settings → Hot Corners. Cinnamon's **Expo** ("Show all workspaces", Ctrl+Alt+Up) is separate and keeps its own look. The two never open on top of each other.

## Known limits

- **Two monitors on X11**: Cinnamon's animations can drop to about 30 FPS, Overview and Expo included, when a redraw covers most of both screens or when a video plays on the other one. The two screens do not refresh at the same instant and X11 waits for both. The same hardware holds 60 FPS with one monitor, or on Wayland. The extension does not need, and does not recommend, changes to Xorg or to the system.
- **Processors in power saving**: short fades can run at 30 FPS because they end before the processor speeds up. Lightweight mode helps on old graphics cards.
- **Touch screens on Wayland** (Cinnamon 6.8): a tap does not reach the window previews, in Cinnamon's own Overview either. Touchpad and mouse work.
- **Touchpad gestures** open and close Overview when the fingers lift; the opening does not follow them. Changing workspace inside Overview does.
