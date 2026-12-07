// Request checks and plain responses, shared by every route.

import { SESSION_ID } from '../lib/ids.js';
import { HOST, PORT } from './config.js';

export function sendJson(res, status, body) {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  res.end(JSON.stringify(body));
}

const MAX_BODY_BYTES = 10_000;

function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) reject(new Error('Request too large'));
      else chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

// A page on another site can make the browser send requests here. The Host check stops
// DNS rebinding; the JSON content type and custom header cannot be sent cross-site without
// a preflight, which this server never approves.
export function isLocalRequest(req) {
  const host = req.headers.host;
  return host === `${HOST}:${PORT}` || host === `localhost:${PORT}`;
}

export function isTrustedPost(req) {
  return (
    (req.headers['content-type'] || '').startsWith('application/json') && req.headers['x-claude-sessions'] === '1'
  );
}

// Browsers say where a request comes from. A GET from another site (an <img> pointing at
// /api/search, say) cannot read the answer, but would still make the server work: refuse it.
// Clients that are not browsers (the Mac app, curl) send no such header.
export function isCrossSite(req) {
  const site = req.headers['sec-fetch-site'];
  return Boolean(site) && site !== 'same-origin' && site !== 'none';
}

// The session id a POST names, or null when the body is not JSON with a well-formed id.
export async function readSessionId(req) {
  try {
    const { sessionId } = JSON.parse(await readBody(req));
    return typeof sessionId === 'string' && SESSION_ID.test(sessionId) ? sessionId : null;
  } catch {
    return null;
  }
}
