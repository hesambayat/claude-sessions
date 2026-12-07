// cmux (https://cmux.com), a terminal app: its panes, and bringing one to the front. Read with
// its CLI over its socket. cmux only answers programs outside it when its socket access (Settings,
// Automation) allows them: password mode (the CLI sends the password saved in Settings), or
// allow all. Otherwise it reports no panes, and sessions in it show their tty alone.

import { existsSync } from 'node:fs';
import { run } from './run.js';

const BUNDLED = '/Applications/cmux.app/Contents/Resources/bin/cmux';
const CMUX_BIN = process.env.CS_CMUX_BIN || (existsSync(BUNDLED) ? BUNDLED : null);
const CMUX_APP_ID = 'com.cmuxterm.app';

/** Runs `cmux <args>`. */
export function runCmux(args) {
  return CMUX_BIN ? run(CMUX_BIN, args) : Promise.reject(new Error('cmux is not installed'));
}

// cmux not installed, not running, or not letting us in: no panes, as for tmux.
export async function cmuxPanes() {
  if (!CMUX_BIN) return new Map();
  const output = await runCmux(['tree', '--json']).catch(() => '');
  return parseCmuxTree(output);
}

/**
 * `cmux tree --json` as a map: tty (/dev/ttysNNN) -> { workspace, pane, surface, label }, for terminal
 * surfaces. Read loosely: a shape it does not know yields no panes.
 */
export function parseCmuxTree(output) {
  const panes = new Map();
  let tree;
  try {
    tree = JSON.parse(output);
  } catch {
    return panes;
  }
  const list = (value) => (Array.isArray(value) ? value : []);
  for (const window of list(tree?.windows)) {
    for (const workspace of list(window?.workspaces)) {
      for (const pane of list(workspace?.panes)) {
        for (const surface of list(pane?.surfaces)) {
          if (surface?.type !== 'terminal' || typeof surface.tty !== 'string' || !/^ttys?\d+$/.test(surface.tty)) continue;
          panes.set(`/dev/${surface.tty}`, {
            workspace: String(workspace.ref),
            pane: String(pane.ref),
            surface: String(surface.ref),
            label: String(workspace.title || workspace.ref),
          });
        }
      }
    }
  }
  return panes;
}

/** Selects the pane's workspace, focuses the pane, and brings cmux to the front. */
export async function focusCmuxPane({ workspace, pane }) {
  await runCmux(['workspace', 'select', workspace]);
  await runCmux(['focus-pane', '--pane', pane, '--workspace', workspace]);
  await run('open', ['-b', CMUX_APP_ID]);
}

/**
 * Opens a new cmux workspace named `name` in `cwd`, running `command` (a line of shell, built
 * with shellLine), and brings it to the front. Rejects when cmux is not installed, not running
 * or not letting us in: the caller then tries the next terminal.
 */
export async function openCmuxWorkspace({ cwd, command, name }) {
  await runCmux(['ping']);
  await runCmux(['new-workspace', '--name', name, '--cwd', cwd, '--command', command, '--focus', 'true']);
  await run('open', ['-b', CMUX_APP_ID]);
}

/**
 * Types `text` and Enter into a cmux terminal. cmux itself refuses while the agent's prompt
 * holds a draft or a question or permission dialog is open, so nothing typed can answer one.
 */
export async function typeIntoCmux({ workspace, surface }, text) {
  await runCmux(['send', '--workspace', workspace, '--surface', surface, '--', `${text}\\n`]);
}
