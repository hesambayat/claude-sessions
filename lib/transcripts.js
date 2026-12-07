// Session transcripts (~/.claude/projects/<project>/<sessionId>.jsonl): finding them, and
// reading model, effort, context size and the latest reply from their end.

import { open, readdir, stat } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { SESSION_ID } from './ids.js';

export const PROJECTS_DIR = process.env.CS_PROJECTS_DIR || join(homedir(), '.claude', 'projects');
const TAIL_BYTES = 512 * 1024;
const transcriptPaths = new Map(); // sessionId -> file path, once found
const transcriptCache = new Map(); // sessionId -> { stamp, info }

export async function findTranscript(sessionId) {
  if (transcriptPaths.has(sessionId)) return transcriptPaths.get(sessionId);
  // The id is used in a file name, so accept only the shape Claude Code produces.
  if (!SESSION_ID.test(sessionId)) return null;
  const projects = await readdir(PROJECTS_DIR).catch(() => []);
  for (const project of projects) {
    const candidate = join(PROJECTS_DIR, project, `${sessionId}.jsonl`);
    if (await stat(candidate).then((s) => s.isFile(), () => false)) {
      transcriptPaths.set(sessionId, candidate);
      return candidate;
    }
  }
  return null; // not cached: a brand-new session writes its transcript a moment later
}

async function readTail(path, size) {
  const length = Math.min(size, TAIL_BYTES);
  const file = await open(path, 'r');
  try {
    const { buffer } = await file.read(Buffer.alloc(length), 0, length, size - length);
    return buffer.toString('utf8');
  } finally {
    await file.close();
  }
}

// Model, effort, context size and last activity per session, read from the end of each
// transcript. A file is only re-read when its size or modification time changed.
export async function transcriptDetails(sessionIds) {
  const details = new Map();
  await Promise.all(
    sessionIds.map(async (sessionId) => {
      try {
        const path = await findTranscript(sessionId);
        if (!path) return;
        const { size, mtimeMs } = await stat(path);
        const stamp = `${size}:${mtimeMs}`;
        let cached = transcriptCache.get(sessionId);
        if (!cached || cached.stamp !== stamp) {
          // A tail with no model turn in it (one very large tool result) keeps the last known values.
          const info = readTranscriptTail(await readTail(path, size)) || cached?.info || null;
          cached = { stamp, info };
          transcriptCache.set(sessionId, cached);
        }
        details.set(sessionId, { ...cached.info, lastActiveAt: Math.round(mtimeMs) });
      } catch {
        // Unreadable transcript: the card shows without these details.
      }
    }),
  );
  // Only live sessions are kept. A path found for search (ended sessions) is found again when
  // asked for, so neither map grows for as long as the server runs.
  for (const map of [transcriptCache, transcriptPaths]) {
    for (const sessionId of map.keys()) if (!sessionIds.includes(sessionId)) map.delete(sessionId);
  }
  return details;
}

// Reads model, effort and context size from the end of a session transcript (JSONL), and the
// end of Claude's latest written reply (lastText), which notifications show. The transcript is
// Claude Code's internal format and may change between versions, so all knowledge of it stays
// in this one function. Returns null when the text holds no finished model turn of the main
// conversation; lastText is null when the tail holds no written reply.
export function readTranscriptTail(text) {
  const lines = text.split('\n');
  let info = null;
  let lastText = null;
  for (let index = lines.length - 1; index >= 0 && !(info && lastText); index -= 1) {
    const line = lines[index];
    // Cheap pre-filter: most lines are tool output or bookkeeping and never need parsing.
    if (!line.includes('"usage"') || !line.includes('"assistant"')) continue;
    let entry;
    try {
      entry = JSON.parse(line);
    } catch {
      continue; // the first line of a tail is usually cut in half
    }
    const usage = entry?.message?.usage;
    const model = entry?.message?.model;
    // Sidechain lines belong to subagents, whose context is not the session's own.
    if (entry.type !== 'assistant' || entry.isSidechain || !usage || typeof model !== 'string') continue;
    if (model.startsWith('<')) continue; // placeholder entries such as "<synthetic>"
    if (!info) {
      const count = (value) => (typeof value === 'number' ? value : 0);
      info = {
        model,
        effort: typeof entry.effort === 'string' ? entry.effort : null,
        // What the model had in front of it on its latest turn, plus what it then wrote.
        contextTokens:
          count(usage.input_tokens) +
          count(usage.cache_read_input_tokens) +
          count(usage.cache_creation_input_tokens) +
          count(usage.output_tokens),
      };
    }
    // A turn that only calls tools has no text: the reply is in an earlier line.
    const content = entry.message.content;
    const written = Array.isArray(content)
      ? content.filter((block) => block?.type === 'text' && typeof block.text === 'string').map((block) => block.text).join('\n')
      : typeof content === 'string' ? content : '';
    if (!lastText && written.trim()) lastText = replyEnd(written);
  }
  return info && { ...info, lastText };
}

// The end of a reply, as one line of at most REPLY_CHARS characters: a question or a result is
// usually in its last sentences. Markdown emphasis and code fences are dropped.
const REPLY_CHARS = 220;
export function replyEnd(text) {
  const plain = text.replace(/```[\s\S]*?```/g, ' ').replace(/[*_`#>]+/g, '').replace(/\s+/g, ' ').trim();
  if (plain.length <= REPLY_CHARS) return plain;
  const tail = plain.slice(-REPLY_CHARS);
  const sentence = tail.search(/[.!?:] [A-Z]/);
  return `…${sentence >= 0 && sentence < REPLY_CHARS / 2 ? tail.slice(sentence + 2) : tail.slice(tail.indexOf(' ') + 1)}`;
}
