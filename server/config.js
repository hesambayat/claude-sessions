// Settings, from the environment. The server listens on 127.0.0.1 only.

import { homedir } from 'node:os';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const HOST = '127.0.0.1';
export const PORT = Number(process.env.CS_PORT) || 4317;
export const POLL_MS = Math.max(1000, Number(process.env.CS_POLL_MS) || 3000);
// The folder the page is served from. Another folder can be tried without replacing the
// current page: CS_PUBLIC_DIR=<folder> npm start
export const PUBLIC_DIR = resolve(fileURLToPath(new URL('..', import.meta.url)), process.env.CS_PUBLIC_DIR || 'public');
export const HOME = homedir(); // lets the page show ~/Projects/x instead of the full path
