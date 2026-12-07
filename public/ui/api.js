// The page's requests to the server (server/actions.js for the POSTs). The custom header and
// JSON content type make a cross-site request need a preflight, which the server never grants.

const ACTION_HEADER = 'x-claude-sessions';
const OFFLINE = 'The dashboard server is not responding. Start it again with: npm start';
// A demo page (?demo=<scene>) says so, and the server answers in words without doing anything.
const DEMO = new URLSearchParams(location.search).has('demo');

/** POSTs a JSON body to an action. Always resolves to `{ ok, message }`. */
export async function post(path, body) {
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
