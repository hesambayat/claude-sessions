// Upkeep of Claude Code itself, in the header:
// - DOCTOR, when `claude doctor` reports a problem (server/health.js). A press says what.
// - RESTART, when background sessions run a Claude Code older than the installed one. Two
//   presses restart them all on the new one (`claude respawn --all`).

import { post } from './api.js';
import { twoPress } from './buttons.js';
import { setAttribute, setHidden } from './dom.js';
import { say } from './readout.js';
import { page, ui } from './state.js';

let restarting = false;
let older = [];

/** Shows or hides both controls for the latest snapshot. */
export function renderUpkeep() {
  const concerns = page.latest?.health?.concerns || [];
  setHidden(ui.doctor, concerns.length === 0);
  setAttribute(ui.doctor, 'aria-label', `Claude Code doctor found ${concerns.length === 1 ? 'a problem' : `${concerns.length} problems`}: press to read`);
  // Pointing at it shows the problem itself, for as long as the pointer stays.
  ui.doctor.dataset.hint = `Claude Code doctor: ${concerns.join(' · ')}`;
  older = (page.latest?.sessions || []).filter((session) => session.olderClaude);
  setHidden(ui.respawn, older.length === 0);
}

export function initUpkeep() {
  ui.doctor.addEventListener('click', () => {
    const concerns = page.latest?.health?.concerns || [];
    if (concerns.length) say(`Claude Code doctor: ${concerns.join(' · ')}. Run claude doctor for the full report.`, { bad: true, mark: '!' });
  });
  twoPress(ui.respawn, ui.respawnText, 'RESTART', {
    ask: () => {
      const names = older.map((session) => session.name).join(', ');
      say(
        `Press RESTART again to restart every background session on the installed Claude Code (${older.length} on an older one: ${names}). A turn in progress may be cut short.`,
        { bad: false, mark: '!' },
      );
    },
    async act() {
      if (restarting) return;
      restarting = true;
      say('Restarting the background sessions...', { bad: false, mark: '·' });
      const answer = await post('/api/respawn', {});
      restarting = false;
      say(answer.message || (answer.ok ? 'Restarted.' : 'That did not work.'), { bad: !answer.ok });
    },
  });
}
