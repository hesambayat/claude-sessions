// The page's requests to the server's actions (server.js `actions`). The custom header and
// JSON content type make a cross-site request need a preflight, which the server never grants.

const ACTION_HEADER = 'x-claude-sessions';
const OFFLINE = 'The dashboard server is not responding. Start it again with: npm start';

/** POSTs `{ sessionId }` to an action. Always resolves to `{ ok, message }`. */
export async function post(path, sessionId) {
  try {
    const response = await fetch(path, {
      method: 'POST',
      headers: { 'content-type': 'application/json', [ACTION_HEADER]: '1' },
      body: JSON.stringify({ sessionId }),
    });
    const answer = await response.json();
    return { ok: Boolean(answer.ok), message: answer.message || '' };
  } catch {
    return { ok: false, message: OFFLINE };
  }
}
