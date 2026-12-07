// Bringing a session's terminal to the front, or opening one for it in a new tmux window.
// Never starts a second Claude process for a session that has one.

import { stat } from 'node:fs/promises';
import { homedir } from 'node:os';
import { CLAUDE_BIN } from './claude.js';
import { SESSION_ID } from './ids.js';
import { errorText } from './run.js';
import { terminalTab } from './terminal-app.js';
import { runTmux, tmuxClientTty } from './tmux.js';

// Runs `claude <args>` in a new tmux window in `cwd`, in the tmux session of the most
// recently used client, then brings that window to the front the way a card's terminal is.
async function openInTmux(cwd, args) {
  const folder = await stat(cwd || '.').then((s) => s.isDirectory() && Boolean(cwd), () => false);
  if (!folder) return { ok: false, message: `Its folder is gone: ${cwd || 'not recorded'}.` };
  const clientTty = await tmuxClientTty();
  if (!clientTty) {
    return { ok: false, message: 'This opens a tmux window, and no terminal is attached to tmux. Run: tmux attach' };
  }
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
  return openInTmux(entry.cwd, [
    '--resume', entry.sessionId, ...(fork ? ['--fork-session'] : []), ...(remote ? ['--remote-control'] : []),
  ]);
}

// Starts a new interactive session in a new tmux window in `cwd`, with `prompt` as its first
// message. `--` ends the options, so a prompt that starts with "-" is still a prompt, and
// Remote Control (whose name is optional) takes no name from it.
export async function startInTmux({ cwd, prompt, remote = false }) {
  return openInTmux(cwd, [...(remote ? ['--remote-control'] : []), ...(prompt ? ['--', prompt] : [])]);
}

// Shows a background session in a new tmux window with `claude attach <id>`. Attaching only
// connects a view to the process Claude Code's background service runs (and starts that again
// for a finished one), so it never makes a second process for a live session.
export async function attachSession({ id, cwd }) {
  if (!SESSION_ID.test(String(id))) return { ok: false, message: 'Not a session id.' };
  return openInTmux(cwd || homedir(), ['attach', id]);
}

// Brings the session's own terminal to the front. Never starts a second Claude process.
export async function focusSession(session) {
  if (!session.tty) {
    return { ok: false, message: 'This session has no terminal to bring forward.' };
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
      : `No Terminal.app tab owns ${session.location}. Only Terminal.app and tmux sessions can be focused.`,
  };
}

// Turns Remote Control on in a running interactive session by typing `/remote-control` into
// its prompt in its tmux pane, then brings the pane to the front: the first time, Claude Code
// asks to confirm in a dialog there. Only for a session that is idle (the caller checks): keys
// typed while a permission prompt is open would answer it.
export async function remoteControlInPane(session) {
  if (!session.pane) return { ok: false, message: 'It is not in tmux: type /remote-control in it yourself.' };
  try {
    await runTmux(['send-keys', '-t', session.pane, '-l', '/remote-control']);
    await runTmux(['send-keys', '-t', session.pane, 'Enter']);
  } catch (error) {
    return { ok: false, message: `Could not type into its pane: ${errorText(error)}` };
  }
  const shown = await focusSession(session).catch(() => ({ ok: false }));
  return {
    ok: true,
    message: `Typed /remote-control into ${session.name}${shown.ok ? '' : ' (its window did not come to the front)'}. The first time, confirm Enable Remote Control there.`,
  };
}
