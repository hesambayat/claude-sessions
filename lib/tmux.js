// tmux: its panes and clients, and the commands that switch or open windows.

import { run } from './run.js';

const TMUX_BIN = process.env.CS_TMUX_BIN || 'tmux';

/**
 * Runs `tmux -u <args>`. -u: without a UTF-8 locale (an app started from Finder or the Dock has
 * none) tmux writes "_" for the tabs in a -F format, and no pane could be read.
 */
export function runTmux(args) {
  return run(TMUX_BIN, ['-u', ...args]);
}

// No tmux server running is the normal case for someone not using tmux: report no panes.
export async function tmuxPanes() {
  const format = '#{pane_id}\t#{pane_tty}\t#{session_name}:#{window_index}.#{pane_index}';
  const output = await runTmux(['list-panes', '-a', '-F', format]).catch(() => '');
  return parseTmuxPanes(output);
}

// The terminal of the tmux client used most recently, or null when none is attached.
export async function tmuxClientTty() {
  const output = await runTmux(['list-clients', '-F', '#{client_activity}\t#{client_tty}']).catch(() => '');
  return pickTmuxClient(output);
}

// One pane per line: "<pane_id>\t<pane_tty>\t<label>".
export function parseTmuxPanes(output) {
  const panes = new Map();
  for (const line of output.split('\n')) {
    const [id, tty, label] = line.split('\t');
    if (id && tty) panes.set(tty, { id, label: label || id });
  }
  return panes;
}

// One client per line: "<client_activity>\t<client_tty>". Returns the most recently used.
export function pickTmuxClient(output) {
  let best = null;
  for (const line of output.split('\n')) {
    const [activity, tty] = line.split('\t');
    if (!tty) continue;
    const at = Number(activity) || 0;
    if (!best || at > best.at) best = { at, tty };
  }
  return best ? best.tty : null;
}
