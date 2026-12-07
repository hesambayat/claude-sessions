// Health of the installed Claude Code, from `claude doctor`. It runs on its own schedule
// (soon after start, then every few hours), never per poll: it checks the network too.

import { doctorReport } from '../lib/claude.js';

const FIRST_CHECK_MS = 10_000;
const CHECK_EVERY_MS = 6 * 60 * 60 * 1000;

let health = { concerns: [] };

/** { concerns }: the doctor lines worth a look, none when all is well or not checked yet. */
export function currentHealth() {
  return health;
}

/** Checks now and then on a timer. `onChange()` is called when the concerns change. */
export function startHealthChecks(onChange) {
  const check = async () => {
    try {
      const concerns = await doctorReport();
      if (JSON.stringify(concerns) === JSON.stringify(health.concerns)) return;
      health = { concerns };
      onChange();
    } catch {
      // No doctor (an older Claude Code) or it failed to run: nothing is known, nothing shown.
    }
  };
  setTimeout(check, FIRST_CHECK_MS).unref();
  setInterval(check, CHECK_EVERY_MS).unref();
}
