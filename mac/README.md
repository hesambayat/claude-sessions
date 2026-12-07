# Sessions for Mac

A native shell around the dashboard: the board in its own window, and a menu bar item that
shows how many sessions need you, with a small board in its dropdown. Plain SwiftUI and
WebKit, no Xcode project and no dependencies.

## Build and run

```sh
sh mac/build.sh                 # builds mac/build/Sessions.app
open mac/build/Sessions.app
```

Needs Xcode (or its command line tools) for `swift build`, and Node 20+ to build with: the
app carries a copy of the `node` it was built with (or `CS_NODE_BIN`), so it runs on Macs
without Node, of the build machine's kind (Apple silicon or Intel). Move `Sessions.app` to `/Applications` to keep it; then "Open at Login" in the menu
bar dropdown starts it with the Mac.

## How it works

- The app carries a copy of `server.js`, `server/`, `lib/` and `public/`, made by `build.sh`.
  Rebuild after changing them.
- The app runs its own server on port 4319, from its own copy of the code: no `npm start`
  needed, and one running on 4317 does not matter. The server stops with the app, also when the
  app is force-quit (it exits when the app's end of its stdin closes).
- The server runs on the app's own Node (`Contents/MacOS/node`). A build without one falls
  back to the `node` the login shell finds, as below.
- Apps opened from Finder get a bare `PATH`, so it asks your login shell (zsh, bash or fish)
  for `PATH` and `node` once, and starts the server with that, so `claude`, `tmux` and `git`
  are found. The shell runs as a login, interactive shell (`-l -i -c`), so `.zshrc` and
  `.bashrc` run too, where nvm and fnm set things up; it gets 10 seconds. Node is the first of:
  1. what that shell's `command -v node` prints
  2. `~/.volta/bin/node`
  3. the newest `~/.nvm/versions/node/*/bin/node`
  4. `~/.local/share/fnm/aliases/default/bin/node`
  5. `~/.local/share/mise/shims/node`
  6. `/opt/homebrew/bin/node`
  7. `/usr/local/bin/node`
- The server's output is appended to `~/Library/Logs/Sessions/server.log`, with a dated line at
  each start. If the server stops on its own, the window and dropdown say so and offer Try
  Again. If another program holds port 4319, the app says so rather than use it.
- The window and the dropdown show the same page as the browser. The menu bar count follows
  the server's live feed.
- Closing the window keeps the app in the menu bar. Quit from the dropdown.
- Notifications: inside the app the page cannot keep web notification permission, so NOTIFY ME
  asks macOS once for the app, and the app sends them itself from the live feed, even with no
  window open. They come when a session needs you (and still does 5 seconds later), or finishes
  a run of 2 minutes or more; never while the board window is in front. Each shows why it waits
  or how long it ran, the end of Claude's latest reply, and the folder, branch and the id's
  first 7 characters. Buttons: Open (brings its terminal to the front, as a click does), Copy ID,
  and Mute This Session (until it ends). Notifications from one folder stack together. They stay on
  screen until dismissed (Persistent); change that in System Settings, Notifications, Sessions.
  The reply text shows on the lock screen too unless "Show previews" there says otherwise.
- The menu bar item is easy to lose on a MacBook: macOS hides items that do not fit beside the
  notch, newest first. Hold Command and drag menu bar icons to make room, or hide some in
  System Settings, Menu Bar.
- The app icon is drawn by `icon.swift`: one word in dots on the board's screen, "idle" (grey)
  or "live" (green), in the board's 5x7 font. Finder shows idle; the Dock icon of the running
  app switches to live while a session runs or needs you. The menu bar marks are dot glyphs drawn in
  `Glyph.swift`: ◆ with a count when sessions need you, ▶ when work runs, ○ when all is idle.

## Limits

- Signed ad hoc, for this Mac only. Not notarised, so it cannot be handed to someone else as is.
- The menu bar keeps the feed open, so the server polls `claude agents` every 3 seconds for as
  long as the app runs, not only while a page is open.
- No desktop widget yet.
- The first click on a card asks macOS to let Sessions control Terminal.
