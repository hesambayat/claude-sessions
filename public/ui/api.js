// The page's requests to the server (server/actions.js for the POSTs). The custom header and
// JSON content type make a cross-site request need a preflight, which the server never grants.

const ACTION_HEADER = 'x-claude-sessions';
const OFFLINE = 'The dashboard server is not responding. Start it again with: npm start';
import { DEMO, STATIC } from './state.js';

// A demo page says so, and the server answers in words without doing anything. The static demo
// has no server: ui/static-demo.js answers instead.
const staticDemo = () => import('./static-demo.js');

/** POSTs a JSON body to an action. Always resolves to `{ ok, message }`. */
export async function post(path, body) {
  if (STATIC) return (await staticDemo()).post(path, body);
  try {
    const response = await fetch(path, {
      method: 'POST',
      headers: { 'content-type': 'application/json', [ACTION_HEADER]: '1' },
      body: JSON.stringify({ ...body, ...(DEMO ? { demo: true } : {}) }),
    });
    const answer = await response.json();
    return { ok: Boolean(answer.ok), message: answer.message || '' };
  } catch {
    return { ok: false, message: OFFLINE };
  }
}

/** GETs JSON from the server, with the page's own ?demo=<scene> along. Null when it fails. */
export async function get(path, params = {}) {
  if (STATIC) return (await staticDemo()).get(path, params);
  const query = new URLSearchParams(location.search);
  for (const [name, value] of Object.entries(params)) query.set(name, value);
  try {
    const response = await fetch(`${path}?${query}`);
    const answer = await response.json();
    return response.ok ? answer : { ...answer, failed: true };
  } catch {
    return null;
  }
}
