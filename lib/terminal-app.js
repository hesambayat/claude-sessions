// Terminal.app, reached through AppleScript: the one terminal whose window can be raised.

import { run } from './run.js';

const FOCUS_TERMINAL_TAB = `
on run argv
  set targetTty to item 1 of argv
  tell application "Terminal"
    repeat with w in windows
      repeat with t in tabs of w
        if (tty of t) is targetTty then
          if miniaturized of w then set miniaturized of w to false
          set selected tab of w to t
          set index of w to 1
          activate
          return "focused"
        end if
      end repeat
    end repeat
  end tell
  return "notfound"
end run`;

// Brings forward the Terminal.app tab that owns a tty. Terminal.app is only addressed when it
// is already running, so this never launches it.
export async function terminalTab(tty) {
  if (!/^\/dev\/tty[\w.]+$/.test(tty)) return 'notfound';
  const running = await run('pgrep', ['-x', 'Terminal']).catch(() => '');
  if (!running.trim()) return 'notfound';
  return (await run('osascript', ['-e', FOCUS_TERMINAL_TAB, tty], 10000)).trim();
}

const OPEN_TERMINAL_WINDOW = `
on run argv
  tell application "Terminal"
    do script (item 1 of argv)
    activate
  end tell
end run`;

/** Opens a new Terminal.app window running `command` (a line of shell, built with shellLine). */
export async function openTerminalWindow(command) {
  await run('osascript', ['-e', OPEN_TERMINAL_WINDOW, command], 10000);
}
