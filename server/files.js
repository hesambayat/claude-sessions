// The page's own files, served from PUBLIC_DIR.

import { readFile } from 'node:fs/promises';
import { extname, resolve, sep } from 'node:path';
import { PUBLIC_DIR } from './config.js';
import { sendJson } from './http.js';

const CONTENT_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.woff2': 'font/woff2',
};

// A path of file names under PUBLIC_DIR, of a known type. No part may start with a dot, so
// "..", "." and hidden files are never named; the resolved path is checked to be inside too.
const PAGE_FILE = /^(?:[\w-][\w.-]*\/)*[\w-][\w.-]*$/;

/** Answers a GET for a page file. Returns false when the path is not one, for the routes to try. */
export async function servePageFile(req, res, pathname) {
  const fileName = pathname === '/' ? 'index.html' : pathname.slice(1);
  const contentType = CONTENT_TYPES[extname(fileName)];
  if (req.method !== 'GET' || !contentType || !PAGE_FILE.test(fileName)) return false;
  const path = resolve(PUBLIC_DIR, fileName);
  const body = path.startsWith(PUBLIC_DIR + sep) ? await readFile(path).catch(() => null) : null;
  if (!body) {
    sendJson(res, 404, { ok: false, message: 'Not found' });
    return true;
  }
  res.writeHead(200, { 'content-type': contentType, 'cache-control': 'no-store' });
  res.end(body);
  return true;
}
