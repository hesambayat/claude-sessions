// Past sessions: every transcript on disk, read once and then only as it grows, kept as the
// words search looks through.

import { open, readdir, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { SESSION_ID } from './ids.js';
import { PROJECTS_DIR } from './transcripts.js';

// The transcript format is internal to Claude Code, so, as with readTranscriptTail, every
// field is read defensively and all knowledge of its shape stays in these functions.

const REMINDER = /<system-reminder>[\s\S]*?<\/system-reminder>/g;
// Tags Claude Code wraps around what it adds to a turn (<task-notification>, <summary>,
// <command-name>): the words inside stay searchable, the tags go.
const TAG = /<\/?[a-z][\w-]*>/gi;
const clean = (text) => text.replace(REMINDER, '').replace(TAG, ' ').trim();

// The words of one message: a string, or the text blocks of a list. Tool calls, tool
// results, thinking and attachments are left out.
function messageText(content) {
  if (typeof content === 'string') return clean(content);
  if (!Array.isArray(content)) return '';
  return content
    .filter((block) => block?.type === 'text' && typeof block.text === 'string')
    .map((block) => clean(block.text))
    .filter(Boolean)
    .join('\n');
}

const oneLine = (text) => text.replace(/\s+/g, ' ').trim();

// What search keeps of a whole transcript: a title, where it ran, when it started, and the
// conversation's words (your prompts and Claude's replies). Null when it has no words.
export function readTranscript(text) {
  const reader = transcriptReader();
  reader.add(text);
  return reader.result();
}

// The same, fed a transcript in pieces of whole lines as it grows: `add(text)` reads more,
// `result()` says what is known so far (null while no message has words).
export function transcriptReader() {
  let customTitle = '';
  let agentName = '';
  let aiTitle = '';
  let firstPrompt = '';
  let cwd = '';
  let branch = '';
  let startedAt = null;
  const words = [];
  const add = (text) => { for (const line of text.split('\n')) {
    // Cheap pre-filter: most lines are tool output or bookkeeping.
    if (!/"type":"(user|assistant|custom-title|agent-name|ai-title)"/.test(line)) continue;
    let entry;
    try {
      entry = JSON.parse(line);
    } catch {
      continue; // a line being written right now
    }
    const string = (value) => (typeof value === 'string' ? value : '');
    if (entry?.type === 'custom-title') customTitle = string(entry.customTitle) || customTitle;
    else if (entry?.type === 'agent-name') agentName = string(entry.agentName) || agentName;
    else if (entry?.type === 'ai-title') aiTitle = string(entry.aiTitle) || aiTitle;
    else if (entry?.type === 'user' || entry?.type === 'assistant') {
      // Subagents, injected context and compaction summaries are not the conversation.
      if (entry.isSidechain || entry.isMeta || entry.isCompactSummary) continue;
      cwd = string(entry.cwd) || cwd;
      branch = string(entry.gitBranch) || branch;
      const said = messageText(entry.message?.content);
      if (!said) continue;
      const at = Date.parse(entry.timestamp);
      if (startedAt === null && Number.isFinite(at)) startedAt = at;
      if (entry.type === 'user' && !firstPrompt && !said.startsWith('<')) firstPrompt = oneLine(said);
      words.push(said);
    }
  } };
  const result = () => {
    if (words.length === 0) return null;
    const title = oneLine(customTitle || agentName || aiTitle) || firstPrompt.slice(0, 80);
    return { title, cwd, branch, startedAt, text: words.join('\n\n') };
  };
  return { add, result };
}

// transcript path -> { size, mtimeMs, offset, reader, entry }. A transcript only grows, so a
// changed one is read on from `offset` (the end of its last whole line); one that shrank or
// was replaced is read again from the start.
const pastIndex = new Map();
let indexing = null;

async function readFrom(path, offset) {
  const handle = await open(path, 'r');
  try {
    const { size } = await handle.stat();
    const buffer = Buffer.alloc(Math.max(0, size - offset));
    const { bytesRead } = await handle.read(buffer, 0, buffer.length, offset);
    return buffer.subarray(0, bytesRead);
  } finally {
    await handle.close();
  }
}

async function refreshPastIndex() {
  const seen = new Set();
  const projects = await readdir(PROJECTS_DIR).catch(() => []);
  for (const project of projects) {
    const names = await readdir(join(PROJECTS_DIR, project)).catch(() => []);
    for (const name of names) {
      // Top-level transcripts only: subagents keep theirs in a folder of the session's own.
      if (!SESSION_ID.test(name.slice(0, -'.jsonl'.length)) || !name.endsWith('.jsonl')) continue;
      const path = join(PROJECTS_DIR, project, name);
      seen.add(path);
      try {
        const { size, mtimeMs } = await stat(path);
        let item = pastIndex.get(path);
        if (item?.size === size && item.mtimeMs === mtimeMs) continue;
        if (!item || size < item.offset) item = { offset: 0, reader: transcriptReader() };
        const added = await readFrom(path, item.offset);
        // Only whole lines: a line being written now is read next time, complete.
        const end = added.lastIndexOf(10) + 1;
        item.reader.add(added.subarray(0, end).toString('utf8'));
        item.offset += end;
        const parsed = item.reader.result();
        item.entry = parsed && { ...parsed, sessionId: name.slice(0, -'.jsonl'.length), lastAt: Math.round(mtimeMs), path };
        Object.assign(item, { size, mtimeMs });
        pastIndex.set(path, item);
      } catch {
        // Unreadable or deleted meanwhile: left out of this search.
      }
    }
  }
  for (const path of pastIndex.keys()) if (!seen.has(path)) pastIndex.delete(path);
}

// Every session that left a transcript, ended or not, with the words of its conversation.
// Only what was added to a file since the last call is read. Claude Code deletes
// transcripts after cleanupPeriodDays (30 by default), so older sessions are gone.
export async function pastSessions() {
  indexing ??= refreshPastIndex().finally(() => {
    indexing = null;
  });
  await indexing;
  return [...pastIndex.values()].map((item) => item.entry).filter(Boolean);
}
