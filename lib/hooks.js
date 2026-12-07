// Instant updates: the Claude Code hook that tells the dashboard a session changed state (README,
// "Instant updates"), added to or taken out of the user's ~/.claude/settings.json on request.
// Invariant: only our own hook entries are ever added or removed (found by POKE_PATH in their
// command); everything else in the file is written back as it was read. A file that cannot be
// read as JSON is never written.

import { copyFile, readFile, rename, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';

const SETTINGS_FILE = process.env.CS_CLAUDE_SETTINGS || join(homedir(), '.claude', 'settings.json');
const POKE_PATH = '/api/poke';
// Needs you (a permission prompt or a question), and finished its turn.
const EVENTS = ['Notification', 'Stop'];

// Tells both servers (npm start on 4317, the Mac app on 4319). One that is not running is
// skipped; it sends no data, gives up after a second, prints nothing and never fails the hook.
export const POKE_COMMAND =
  `curl -s --max-time 1 -X POST -H 'content-type: application/json' -H 'x-claude-sessions: 1' -d '{}' ` +
  `http://127.0.0.1:4317${POKE_PATH} http://127.0.0.1:4319${POKE_PATH} >/dev/null 2>&1; exit 0`;

const ours = (hook) => typeof hook?.command === 'string' && hook.command.includes(POKE_PATH);

/** Whether settings hold our hook for every event. */
export function hasInstantHook(settings) {
  return EVENTS.every((event) => (settings?.hooks?.[event] ?? []).some((group) => (group?.hooks ?? []).some(ours)));
}

/** Settings with our hook added (on) or taken out (off), everything else as it was. */
export function withInstantHook(settings, on) {
  const next = structuredClone(settings ?? {});
  const hooks = next.hooks && typeof next.hooks === 'object' ? next.hooks : {};
  for (const event of EVENTS) {
    // Our entries out first, so on never adds a second one.
    const groups = (Array.isArray(hooks[event]) ? hooks[event] : [])
      .map((group) => (Array.isArray(group?.hooks) ? { ...group, hooks: group.hooks.filter((hook) => !ours(hook)) } : group))
      .filter((group) => !Array.isArray(group?.hooks) || group.hooks.length > 0);
    if (on) groups.push({ hooks: [{ type: 'command', command: POKE_COMMAND }] });
    if (groups.length) hooks[event] = groups;
    else delete hooks[event];
  }
  if (Object.keys(hooks).length) next.hooks = hooks;
  else delete next.hooks;
  return next;
}

// The settings file as an object: {} when there is none, null when it cannot be read as JSON.
async function readSettings() {
  let text;
  try {
    text = await readFile(SETTINGS_FILE, 'utf8');
  } catch (error) {
    if (error.code === 'ENOENT') return {};
    throw error;
  }
  try {
    const settings = JSON.parse(text);
    return settings && typeof settings === 'object' && !Array.isArray(settings) ? settings : null;
  } catch {
    return null;
  }
}

/** { on } now, or { on: false, message } when the settings file cannot be read. */
export async function instantState() {
  const settings = await readSettings();
  if (!settings) return { on: false, message: `${SETTINGS_FILE} is not valid JSON.` };
  return { on: hasInstantHook(settings) };
}

/** Adds or removes the hook. Answers { ok, on, message }. */
export async function setInstant(on) {
  const settings = await readSettings();
  if (!settings) return { ok: false, on: false, message: `Left ${SETTINGS_FILE} alone: it is not valid JSON.` };
  // Already as asked: on with every event hooked, or off with no trace of ours left.
  const already = on ? hasInstantHook(settings) : !JSON.stringify(settings.hooks ?? {}).includes(POKE_PATH);
  if (already) {
    return { ok: true, on, message: on ? 'Instant updates are on.' : 'Instant updates are off.' };
  }
  // A copy of the file as it was, then the new one written beside it and moved over it, so a
  // crash halfway leaves the old file whole.
  await copyFile(SETTINGS_FILE, `${SETTINGS_FILE}.bak-claude-sessions`).catch((error) => {
    if (error.code !== 'ENOENT') throw error;
  });
  const temp = `${SETTINGS_FILE}.claude-sessions.tmp`;
  await writeFile(temp, `${JSON.stringify(withInstantHook(settings, on), null, 2)}\n`);
  await rename(temp, SETTINGS_FILE);
  return {
    ok: true,
    on,
    message: on
      ? 'Instant updates are on for sessions started from now on. Restart a running session to include it.'
      : 'Instant updates are off.',
  };
}
