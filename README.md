# claude-sessions

I run several Claude Code sessions at once and kept losing track of which one was waiting on me.
This is a small page that lists my sessions, shows which ones need me, and jumps to the right
terminal when I click one. That's mostly it.

There are probably better tools for this. This one fits how I work; if it helps you too, great,
and if you make it better, I'd love to see it.

**Try the demo** (made-up sessions, nothing to install): https://hesambayat.github.io/claude-sessions/

## Getting started

You need a Mac with Apple silicon (M1 or newer) and
[Claude Code](https://docs.claude.com/en/docs/claude-code/setup) installed and signed in. This
app only shows your sessions; Claude Code is what runs them.

1. **Download** `Sessions.zip` from the
   [latest release](https://github.com/hesambayat/claude-sessions/releases/latest).
2. **Open the ZIP** (double-click it in Downloads) and drag **Sessions** into your
   **Applications** folder.
3. **Open Sessions.** The first time, macOS says "Apple could not verify Sessions is free of
   malware" and offers **Move to Bin**. Don't: the app is fine, it just isn't signed by a paid
   Apple developer account. Click **Done**, then open **System Settings > Privacy & Security**,
   scroll down, and click **Open Anyway** next to "Sessions was blocked". You only do this once.

That's it. Your Claude Code sessions show up in the window, and a small icon in the menu bar
says when one needs you. Clicking a session brings its Terminal window to the front.

Good to know:

- Everything stays on your Mac. Nothing is sent anywhere.
- The first click on a session may make macOS ask whether Sessions may control Terminal. Say
  OK: that is how it brings the right window to the front.
- "Open at Login" in the menu bar icon's menu starts it with your Mac.
- "Instant Updates" there makes a session that needs you show up at once, instead of within 3
  seconds. It adds a small hook to your Claude Code settings; untick it to take it out.
- It works best with [tmux](https://github.com/tmux/tmux/wiki), if you use it: then it can also
  reopen ended sessions and start new ones.

Something confusing or broken? Please [open an issue](https://github.com/hesambayat/claude-sessions/issues).
Forks and pull requests are very welcome.

## What it looks like

![The board: sessions that need you first, then running, then idle](docs/board.png)

It can also search your past conversations and reopen them:

![Search across past sessions](docs/search.png)

## For developers

- macOS (window raising uses Terminal.app and AppleScript).
- Node 20 or newer. No dependencies to install.
- Claude Code with `claude agents --json` (tested with 2.1.337), on `PATH`.
- Optional: tmux, to switch to a session's pane and to open ended sessions again; or cmux, to
  switch to a session's pane there.

Run it as a page in your browser instead of the app (no build needed):

```sh
npm start        # then open http://127.0.0.1:4317
npm run demo     # the same, with made-up sessions at http://127.0.0.1:4317/?demo=mixed
npm test
```

### Search from any terminal

`claude-sessions` searches every past session from the terminal you are in (cmux, tmux,
Terminal, anything), with no server or app running:

```sh
npm link                          # once, from this folder: puts claude-sessions on PATH
claude-sessions                   # type to search; enter opens, ^f forks, esc quits
claude-sessions refund rounding   # starts with that query
claude-sessions --list refund     # plain rows (id, when, title, folder) for scripts
claude-sessions rm 0badc0de        # move a session's transcript to the Trash (Put Back restores it)
```

Enter on an ended session resumes it right there (`claude --resume <id>`, in its folder). One
that is still running is never started twice: it is brought to the front where it runs, as a
card press does (a background session no terminal shows is attached here). Whether it runs is
read again at the moment you press Enter. ^F forks (`--fork-session`), which is safe either way.
`rm` takes a full id or its first 8 characters, refuses one that matches more than one session,
and never moves a session that is running.

The Mac app: `sh mac/build.sh` (needs Xcode or `xcode-select --install`); see
[mac/README.md](mac/README.md). It carries its own Node. Pushing a `v*` tag builds it and
attaches `Sessions.zip` to a GitHub release (`.github/workflows/release.yml`).

| Variable | Default | Meaning |
|---|---|---|
| `CS_PORT` | `4317` | Port on 127.0.0.1 |
| `CS_POLL_MS` | `3000` | How often sessions are re-read (minimum 1000) |
| `CS_CLAUDE_BIN` | `claude` | Path to the Claude Code CLI |
| `CS_TMUX_BIN` | `tmux` | Path to tmux |
| `CS_PROJECTS_DIR` | `~/.claude/projects` | Where Claude Code keeps session transcripts |
| `CS_PUBLIC_DIR` | `public` | Folder the page is served from |
| `CS_STATUS_DIR` | `~/.claude-sessions/status` | Where the status line script writes context usage |

## The page

The page in `public/` is a dot-matrix billboard: one page-wide grid of dots, with all text and
frames drawn as lit dots on it. It has no dependencies.

- Two web components, `<dot-text>` and `<dot-meter>`, draw everything, in two bitmap fonts
  (`5x7`, and a proportional 5-row `small` caps font). `matrix-demo.html` shows every glyph.
- Each card's state line starts with a small dot-matrix mascot: asleep with a drifting z when
  idle, stepping and bobbing beside a twinkle while running, waving with a "!" when the session
  needs you. Its frames are drawings in `public/matrix/mascot.js`; with reduced motion it
  holds still.
- Hovering or focusing a card shows its full name, folder and branch on the line at the bottom.
- **Search** (the SEARCH button, or `/`): type to search every session's conversation. A match
  in the title or session id ranks first; then newest first, with the latest match. A session
  that is still open says what it is doing (needs you, running, idle) in its card's colour;
  pressing it brings its terminal to the front. An ended one opens again in a new window.
  Each result shows its memory and disk use, when it was last active, and its id. Beside the
  id, a result can also:
  - FORK: continue it under a new id in a new window (`--resume <id> --fork-session`).
    The original is left as it is.
  - ☰ (running background sessions): its latest output, without attaching, as on its card.
  - CLEAR (finished background sessions): asks first, then takes it off Claude Code's
    background list (`claude rm <id>`). Its conversation stays, so search still finds it.

  Esc closes search.
- **New session** (the NEW button, or `n`): an optional first message, a folder, and how it
  runs. BACKGROUND starts it with `claude --bg`; WINDOW opens it in a new window; REMOTE turns
  Remote Control on, which needs an interactive session, so it opens in a new window too. Only a folder
  a live or past session ran in can be picked. Enter starts it.
- **Remote** (interactive sessions): the Remote Control icon on the card is lit green while
  Remote Control is on in the session; a press opens its claude.ai/code page. When it is off
  (sessions in tmux or cmux only), the icon asks first, then types `/remote-control` into the
  session's pane and brings it to the front. The first time, Claude Code asks there to confirm.
  Only while the session is idle: keys typed into a permission prompt would answer it. In tmux, a
  draft left in its prompt would be sent along; cmux refuses to type over a draft or a dialog. Whether it is on is read from
  `~/.claude/sessions/<pid>.json` (`bridgeSessionId`), a file internal to Claude Code; all
  knowledge of it is in `lib/remote.js`.
- **Log** (background sessions): the log icon (☰) on the card shows the session's latest
  terminal output without attaching (`claude logs <id>`, replayed from its raw screen output by
  `lib/screen.js`) in place of the board, read again every 2 seconds. ATTACH there opens it in a
  terminal, as a press on its card does. Esc goes back.
- **Worktree**: a session in a linked git worktree says so beside its branch.
- **Upkeep of Claude Code**: DOCTOR shows in the header when `claude doctor` reports a problem
  (checked 10 seconds after start, then every 6 hours); a press says what. RESTART shows when
  background sessions started before the installed Claude Code (its binary is newer than they
  are); two presses run `claude respawn --all` to restart them on it. A turn in progress may be
  cut short.

![Search with demo data](docs/search.png)

Made-up sessions for trying the page in every state: add `?demo=mixed` to the address (also
`calm`, `one`, `many`, `empty`, `error`).

**Static demo** (no server, for GitHub Pages): `npm run build:pages` writes `site/`, the page
marked `<html data-static>` with `lib/demo.js` and `lib/search.js` beside it, so the page makes
its own demo answers (`public/ui/static-demo.js`); actions only say what they would do.
`.github/workflows/pages.yml` publishes it on every push to main, once Settings > Pages >
Source is set to GitHub Actions. The same `?demo=<scene>` works there.

## Code layout

No dependencies: Node's standard library on the server, plain modules in the page.

```
server.js          the routes; starts the server
server/            HTTP: config, request checks, page files, the polled snapshot and its
                   event stream, search, logs, known folders, claude doctor on its own
                   schedule (health.js), and the POST actions
lib/               reading sessions, one module per source: claude.js (the CLI), processes.js
                   (ps), tmux.js, git.js, transcripts.js, disk.js, statusline.js, past.js and
                   search.js (search); sessions.js puts a poll together; windows.js and
                   terminal-app.js bring a terminal forward or open one; run.js starts
                   every program; ids.js is the session id shape; demo.js
public/app.js      the page's entry: wires the parts below
public/ui/         the page's parts: layout, header, cards, buttons, the views that stand in
                   for the board (search, new session, logs), upkeep, readout line,
                   notifications, and the shared state
public/view/       pure: a session in, the strings a card or search result shows out
public/matrix/     the dot-matrix engine: fonts, layout, and the <dot-text>/<dot-meter> elements
public/styles/     the look, one file per part, linked in order from index.html
mac/               the native Mac app (see mac/README.md)
scripts/           build-pages.mjs: the static demo for GitHub Pages
test/lib/, test/public/   one test file per module; `npm test` runs them all
```

Pure modules (`lib/` parsers, `public/view/`, `public/matrix/font.js`) touch no DOM and start no
process, so the tests run them in Node.

## How it works

- **State** comes from `claude agents --json --all`, polled while a page is open. That command
  is a research preview, so its fields may change between Claude Code versions. All knowledge of
  its shape is in `normalizeAgent` in `lib/claude.js`. `--all` also lists finished background
  sessions (no process, state `done`); the board leaves those out, and search finds them.
- **Location** is derived on every poll: the session's `pid` gives its tty (`ps`), and a tty that
  belongs to a tmux pane gives the pane (`tmux list-panes -a`). A background session's own tty
  belongs to Claude Code's background service and no window shows it, so its location is instead
  the terminal running `claude attach <id or name>` on it (from `ps -A -o tty=,command=`), when
  one is open and its target names no other live session.
- **Branch** is read from the git HEAD file that governs the session's folder (a worktree's
  too), so no git process runs per poll; a detached HEAD shows its short commit id.
- **Model, effort, context size and last activity** come from the end of the session's
  transcript in `~/.claude/projects/<project>/<session-id>.jsonl`. Only metadata is read, never
  message text, and a file is re-read only when it changed. That format is internal to Claude
  Code and may change; all knowledge of it is in `readTranscriptTail` in `lib/transcripts.js`.
  Context size is the token count of the latest model turn. The transcript does not say how
  large the model's window is, so the percentage comes from the status line (see below).
- **Memory** is the resident memory (RSS) of the session's whole process tree: its `pid` plus
  every descendant (MCP servers, shells, tool processes). One `ps -A` call per poll lists every
  process, with the terminal and memory of each, whatever the number of sessions (about 20 ms on
  a test machine). Shared pages are counted once per process, so the sum can be more than the
  memory actually in use.
- **Disk** is the space on disk (allocated blocks, as `du` counts them) of the session's
  transcript plus the folder of the same name beside it, which holds subagent transcripts and
  saved tool results. Only file sizes are read, never contents, and symbolic links are not
  followed. A folder is walked again only when its stamp (the mtimes of it and its subfolders)
  changes, and at least once a minute to catch files that only grew: about 0.3 ms per poll when
  nothing changed, 7 ms to walk a folder of 80 files and 90 MB.
- **Click** focuses the terminal that holds that pid. In tmux: `tmux switch-client` to the pane,
  then the Terminal.app tab of the most recently used tmux client is raised. Outside tmux: the
  Terminal.app tab with that tty is raised. In [cmux](https://cmux.com): its workspace is selected,
  the pane focused and cmux brought to the front (`lib/cmux.js`; panes are matched by tty from
  `cmux tree --json`). cmux answers programs outside it only when its socket access allows them
  (Settings, Automation: password mode, whose saved password the CLI sends). A second Claude
  process is never started. A
  background session that no terminal shows opens in a new window running
  `claude attach <id>`, which only connects a view to the running process.
- **Session id**: every card and search result has a small button with the first block of its
  session id; a press copies the whole id to the clipboard (for `claude --resume <id>` and the
  like). On a card it sits in the bottom-right corner, left of the card's icons.
- **Stop** (background sessions only): the stop icon (■) in the card's corner asks first, and a
  second press within 4 seconds runs `claude stop <id>`. The conversation is kept; search finds
  it.
- **New windows** (a new session, an ended one reopened, a fork, an attach) open in the first
  terminal that can take one: [cmux](https://cmux.com), as a new workspace named for the session,
  if it answers; else tmux, as a new window in the session of the most recently used client; else
  a new Terminal.app window. cmux and Terminal.app take a line of shell, so the command is built
  by `shellLine` in `lib/run.js`, every argument single-quoted: a prompt is never read as shell.
- **Search** reads every top-level transcript in `~/.claude/projects` once and keeps, in memory,
  only the words of each conversation: your prompts and Claude's replies. Tool calls and their
  output, thinking, attachments, subagents and injected context are left out. The index is
  built in the background when the server starts; afterwards only what was added to a file is
  read. The query is one phrase, matched in any case against those words and the session's
  title, id, folder and branch. All knowledge of the format is in
  `readTranscript` in `lib/past.js`.
- **Resume** opens a new window in the tmux session of the most recently used tmux client, in the
  session's folder, running `claude --resume <session-id>` directly (no shell), then switches to
  it and raises Terminal.app as a click on a card does. A finished background session (listed by
  `claude agents --all` as `done`) is opened with `claude attach <id>` instead, as `claude stop`
  says to.

Invariants:
- A card may only point at a terminal that shows that very session: the tty of its own live pid,
  or for a background session the tty of a `claude attach` naming it and no other. The page sends
  only a session id; pid, tty and pane always come from the server's own fresh reading.
- `claude stop` runs only for a session the server itself just saw live and in the background.
- `claude --resume` is started only for a session with no live process, checked against a fresh
  poll; a session that is still running is only brought to the front. For 30 seconds after a
  window is opened for a session (resume or attach), no second one is opened for it, so a double
  click cannot make two.
- The search query is only compared with text. Folder, session id and command come from the
  server's own index of transcripts, never from the page.
- A new session starts only in a folder the server already knows (a live or past session's).
  Its first message is passed as one argument after `--`, never through a shell.
- `claude rm` runs only for a session the server lists as a finished background one.
- Keys are typed into a session (REMOTE) only when the server just saw it idle, in its own tmux
  pane, and the text typed is fixed: `/remote-control`.

## Context percent

The percentage needs the size of the session's context window, which only Claude Code knows. It
passes that to the status line script on stdin, so the script hands it on. Add this to
`~/.claude/statusline-command.sh`, right after the line `input=$(cat)` (needs `jq`):

```bash
# --- Share context usage with the claude-sessions dashboard ---
# Writes one small file per session; the dashboard reads the percentage from it.
status_dir="$HOME/.claude-sessions/status"
sid=$(echo "$input" | jq -r '.session_id // ""')
if [[ "$sid" =~ ^[A-Za-z0-9_-]+$ ]] && mkdir -p "$status_dir" 2>/dev/null; then
  echo "$input" | jq -c '{session_id, context_window}' > "$status_dir/$sid.json.tmp" 2>/dev/null \
    && mv -f "$status_dir/$sid.json.tmp" "$status_dir/$sid.json" 2>/dev/null
fi
```

Each file holds the session id and the context numbers, nothing else. A card shows the
percentage once that session's status line has drawn again; without the snippet, cards show the
token count alone. Files of ended sessions stay in `~/.claude-sessions/status` (a few hundred
bytes each) until deleted by hand.

## Instant updates

The board reads sessions every 3 seconds. A Claude Code hook can tell it the moment a session
needs you (Notification) or finishes its turn (Stop), so the board and the Mac app's notification
change at once. In the Mac app, tick **Instant Updates** in the menu bar dropdown: it adds the
hook to `~/.claude/settings.json` (and unticking takes it out again; `lib/hooks.js` touches only
its own entries, keeps a copy of the file as `settings.json.bak-claude-sessions`, and leaves a file
it cannot read alone). Or add it by hand (merge with any `hooks` you have):

```json
{
  "hooks": {
    "Notification": [{ "hooks": [{ "type": "command", "command": "curl -s --max-time 1 -X POST -H 'content-type: application/json' -H 'x-claude-sessions: 1' -d '{}' http://127.0.0.1:4317/api/poke http://127.0.0.1:4319/api/poke >/dev/null 2>&1; exit 0" }] }],
    "Stop": [{ "hooks": [{ "type": "command", "command": "curl -s --max-time 1 -X POST -H 'content-type: application/json' -H 'x-claude-sessions: 1' -d '{}' http://127.0.0.1:4317/api/poke http://127.0.0.1:4319/api/poke >/dev/null 2>&1; exit 0" }] }]
  }
}
```

It tells both servers (`npm start` on 4317 and the Mac app on 4319); one that is not running is
skipped. It sends no data, gives up after a second, and never fails the hook. Each poke reads
sessions at once and again a second later (the hook can fire just before Claude Code records the
new state); pokes that arrive during a read are merged into one more. Without the hook, the
3-second poll still catches every change. Claude Code reads hooks when a session starts, so
sessions already running include it once restarted.

## Limits

- Raising a window works for Terminal.app only. In another terminal app, tmux still switches to
  the right pane, but the window is not brought forward.
- The first click asks macOS for permission to control Terminal (Automation).
- Search only sees what Claude Code still keeps: it deletes transcripts after
  `cleanupPeriodDays` (30 by default, set in `~/.claude/settings.json`).
- Building the index reads every transcript once (about 650 MB in 3 seconds on a test
  machine), in the background after start. It then takes about 80 MB of memory.
- Resuming needs tmux with a terminal attached (`tmux attach`). Without tmux it says so and
  does nothing.
- Search matches one phrase exactly (any case): no word order, no typos.
- LOG works only while a background session runs: `claude logs` keeps no output once it ends.
- Whether `claude respawn --all` waits for a turn in progress is not documented; RESTART warns
  that one may be cut short.
- Remote Control with `--bg` is not documented, so REMOTE always opens a window.
- In a browser, notifications come from the page, so they only arrive while it is open. The Mac
  app sends its own (mac/README.md).
- Each poll starts the `claude` CLI (about 0.2s of CPU). Raise `CS_POLL_MS` if that is too much.

## Security

The server listens on 127.0.0.1 only. It rejects requests whose `Host` is not this server, and
the endpoints that act (`POST /api/focus`, `resume`, `fork`, `remote`, `stop`,
`remove`, `start`, `respawn`) need a JSON
content type and a
custom header, which other websites cannot send. No command is ever built from text the page
sends, except a new session's first message, which goes to `claude` as one argument after
`--`. `GET /api/search` and `GET /api/logs` return conversation text, but only to this page: the `Host` check stops
other sites from reading it through DNS rebinding.
