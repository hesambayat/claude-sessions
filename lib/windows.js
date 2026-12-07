// Bringing a session's terminal to the front, or opening one for it in a new window.
// Never starts a second Claude process for a session that has one.
// Invariant: a new window opens in the first terminal that can take one: cmux, if it answers;
// else tmux, if a terminal is attached to it; else a new Terminal.app window.

import { stat } from 'node:fs/promises';
import { homedir } from 'node:os';
import { basename } from 'node:path';
import { CLAUDE_BIN } from './claude.js';
import { SESSION_ID } from './ids.js';
import { focusCmuxPane, openCmuxWorkspace, typeIntoCmux } from './cmux.js';
import { errorText, shellLine } from './run.js';
import { openTerminalWindow, terminalTab } from './terminal-app.js';
import { runTmux, tmuxClientTty } from './tmux.js';

// Runs `claude <args>` in `cwd` in a new window: a cmux workspace named `name`, else a tmux
// window, else a Terminal.app window (see the invariant above). `started`: the window exists.
async function openWindow(cwd, args, name) {
  const folder = await stat(cwd || '.').then((s) => s.isDirectory() && Boolean(cwd), () => false);
  if (!folder) return { ok: false, message: `Its folder is gone: ${cwd || 'not recorded'}.` };
  const command = shellLine([CLAUDE_BIN, ...args]);
  try {
    await openCmuxWorkspace({ cwd, command, name });
    return { ok: true, started: true, message: `Opened ${name} in a new cmux workspace.` };
  } catch {
    // cmux not installed, not running, or not letting us in: the next terminal.
  }
  const clientTty = await tmuxClientTty();
  if (clientTty) return openInTmux(cwd, args, clientTty);
  try {
    await openTerminalWindow(`cd ${shellLine([cwd])} && ${command}`);
    return { ok: true, started: true, message: `Opened ${name} in a new Terminal window.` };
  } catch (error) {
    const denied = /-1743|not authori[sz]ed/i.test(errorText(error));
    return {
      ok: false,
      message: denied
        ? 'macOS blocked control of Terminal. Allow it under System Settings, Privacy & Security, Automation.'
        : `Could not open a window for it: ${errorText(error)}`,
    };
  }
}

// Runs `claude <args>` in a new tmux window in `cwd`, in the tmux session of the client
// `clientTty`, then brings that window to the front the way a card's terminal is.
async function openInTmux(cwd, args, clientTty) {
  const tmuxSession = (await runTmux(['display-message', '-p', '-c', clientTty, '#{session_name}'])).trim();
  // Given as separate arguments, the command runs directly, never through a shell. PATH is
  // this server's, where `claude` is known to work.
  const pane = (
    await runTmux([
      'new-window', '-P', '-F', '#{pane_id}', '-t', `${tmuxSession}:`, '-c', cwd,
      '-e', `PATH=${process.env.PATH || ''}`, '--', CLAUDE_BIN, ...args,
    ])
  ).trim();
  // started: the window exists now, whether or not it could be raised.
  const shown = await focusSession({ tty: clientTty, pane, location: `tmux ${tmuxSession} (new window)` }).catch(
    (error) => ({ ok: false, message: `Opened in tmux ${tmuxSession}, but could not switch to it: ${errorText(error)}` }),
  );
  return { ...shown, started: true };
}

// Opens an ended session again with `claude --resume <id>`. The caller must have checked that
// no live process holds the session: two processes on one session would both write to it.
// `fork` continues it under a new session id instead (--fork-session), which leaves the
// original as it was and is safe even while it runs. `remote` turns on Remote Control, so
// claude.ai/code and the Claude app can follow and steer it.
export async function resumeSession(entry, { fork = false, remote = false } = {}) {
  if (!SESSION_ID.test(entry.sessionId)) return { ok: false, message: 'Not a session id.' };
  return openWindow(
    entry.cwd,
    ['--resume', entry.sessionId, ...(fork ? ['--fork-session'] : []), ...(remote ? ['--remote-control'] : [])],
    `${fork ? 'fork of ' : ''}${entry.title || entry.sessionId.slice(0, 8)}`.slice(0, 60),
  );
}

// Starts a new interactive session in a new window in `cwd`, with `prompt` as its first
// message. `--` ends the options, so a prompt that starts with "-" is still a prompt, and
// Remote Control (whose name is optional) takes no name from it.
export async function startInWindow({ cwd, prompt, remote = false }) {
  return openWindow(cwd, [...(remote ? ['--remote-control'] : []), ...(prompt ? ['--', prompt] : [])], basename(cwd) || 'claude');
}

// Shows a background session in a new window with `claude attach <id>`. Attaching only
// connects a view to the process Claude Code's background service runs (and starts that again
// for a finished one), so it never makes a second process for a live session.
export async function attachSession({ id, cwd }) {
  if (!SESSION_ID.test(String(id))) return { ok: false, message: 'Not a session id.' };
  return openWindow(cwd || homedir(), ['attach', id], `attach ${id}`);
}

// Brings the session's own terminal to the front. Never starts a second Claude process.
export async function focusSession(session) {
  if (!session.tty) {
    return { ok: false, message: 'This session has no terminal to bring forward.' };
  }

  if (session.cmux) {
    // The pane can have closed since the poll that found it, or cmux stopped letting us in.
    try {
      await focusCmuxPane(session.cmux);
      return { ok: true, message: `Focused ${session.location}.` };
    } catch (error) {
      return { ok: false, message: `Could not focus it in cmux: ${errorText(error, 160)}` };
    }
  }

  let windowTty = session.tty;
  if (session.pane) {
    const clientTty = await tmuxClientTty();
    if (!clientTty) {
      return { ok: false, message: 'The session is in tmux, but no terminal is attached to tmux. Run: tmux attach' };
    }
    // A pane id as the target switches session, window and pane in one step. The pane can
    // have closed since the poll that found it.
    try {
      await runTmux(['switch-client', '-c', clientTty, '-t', session.pane]);
    } catch {
      return { ok: false, message: `Its tmux pane is gone: ${session.location}.` };
    }
    windowTty = clientTty;
  }

  let result;
  try {
    result = await terminalTab(windowTty);
  } catch (error) {
    const denied = /-1743|not authori[sz]ed/i.test(errorText(error));
    return {
      ok: false,
      message: denied
        ? 'macOS blocked control of Terminal. Allow it under System Settings, Privacy & Security, Automation.'
        : `Could not reach Terminal: ${errorText(error)}`,
    };
  }
  if (result === 'focused') return { ok: true, message: `Focused ${session.location}.` };
  return {
    ok: Boolean(session.pane),
    message: session.pane
      ? `Switched tmux to ${session.location}. The window was not raised: only Terminal.app can be raised.`
      : `No Terminal.app tab owns ${session.location}. Only Terminal.app, tmux and cmux sessions can be focused; for cmux, allow other programs in its Settings, Automation (socket access: password).`,
  };
}

// Turns Remote Control on in a running interactive session by typing `/remote-control` into
// its prompt in its tmux or cmux pane, then brings the pane to the front: the first time,
// Claude Code asks to confirm in a dialog there. Only for a session that is idle (the caller
// checks): keys typed while a permission prompt is open would answer it. (cmux checks this
// itself too, and also refuses while the prompt holds a draft.)
export async function remoteControlInPane(session) {
  if (!session.pane && !session.cmux) return { ok: false, message: 'It is not in tmux or cmux: type /remote-control in it yourself.' };
  try {
    if (session.pane) {
      await runTmux(['send-keys', '-t', session.pane, '-l', '/remote-control']);
      await runTmux(['send-keys', '-t', session.pane, 'Enter']);
    } else {
      await typeIntoCmux(session.cmux, '/remote-control');
    }
  } catch (error) {
    return { ok: false, message: `Could not type into its pane: ${errorText(error)}` };
  }
  const shown = await focusSession(session).catch(() => ({ ok: false }));
  return {
    ok: true,
    message: `Typed /remote-control into ${session.name}${shown.ok ? '' : ' (its window did not come to the front)'}. The first time, confirm Enable Remote Control there.`,
  };
}
