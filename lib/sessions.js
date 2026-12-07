// Pure data shaping: no process spawning here, so it can be tested without Claude Code or tmux.

/** A session id or short id as Claude Code writes them: the only shape ever passed on to a command or a path. */
export const SESSION_ID = /^\w[\w-]*$/; // never a leading '-': it would read as an option

// `claude agents --json` is a research preview, so every field is read defensively
// and all knowledge of its shape stays in this one function.
export function normalizeAgent(raw) {
  if (!raw || typeof raw !== 'object' || typeof raw.sessionId !== 'string') return null;
  const waitingFor = typeof raw.waitingFor === 'string' && raw.waitingFor ? raw.waitingFor : null;
  const status = typeof raw.status === 'string' ? raw.status : 'unknown';
  const state = typeof raw.state === 'string' ? raw.state : null;

  let attention = 'idle';
  if (waitingFor || status === 'waiting' || state === 'blocked') attention = 'needs_you';
  else if (status === 'busy') attention = 'running';

  return {
    sessionId: raw.sessionId,
    // The short id `claude attach`, `stop` and `rm` take.
    id: typeof raw.id === 'string' && SESSION_ID.test(raw.id) ? raw.id : raw.sessionId.slice(0, 8),
    name: typeof raw.name === 'string' && raw.name ? raw.name : raw.sessionId.slice(0, 8),
    cwd: typeof raw.cwd === 'string' ? raw.cwd : '',
    kind: typeof raw.kind === 'string' ? raw.kind : 'unknown',
    pid: Number.isInteger(raw.pid) ? raw.pid : null,
    startedAt: typeof raw.startedAt === 'number' ? raw.startedAt : null,
    status,
    state,
    waitingFor,
    attention,
  };
}

// `--all` also lists background sessions that have finished: no process and state "done".
// The board shows live sessions only (an ended one is found and reopened through search).
const isEnded = (raw) => raw?.state === 'done' || (!Number.isInteger(raw?.pid) && typeof raw?.status !== 'string');

export function parseAgents(json) {
  const list = JSON.parse(json);
  if (!Array.isArray(list)) throw new Error('claude agents --json did not return a list');
  return list.filter((raw) => !isEnded(raw)).map(normalizeAgent).filter(Boolean);
}

// The background sessions that have finished, sessionId -> short id. Such a session is
// opened again with `claude attach <id>`, not `claude --resume`.
export function parseEndedBackground(json) {
  const ended = new Map();
  const list = JSON.parse(json);
  if (!Array.isArray(list)) return ended;
  for (const raw of list) {
    const agent = isEnded(raw) ? normalizeAgent(raw) : null;
    if (agent?.kind === 'background') ended.set(agent.sessionId, agent.id);
  }
  return ended;
}

// `ps -A -o tty=,command=` rows of `claude attach <target>` processes: the terminals where
// someone is looking at a background session. The target is what was typed: a short id, a
// session id, or part of the session's name.
export function parseAttachClients(output) {
  const clients = [];
  for (const line of output.split('\n')) {
    // The command itself must be claude (any path to it); `vim claude attach.md` is not.
    const match = line.trim().match(/^(\S+)\s+(?:\S*\/)?claude\s+attach\s+(.+)$/);
    if (!match || match[1] === '??' || match[1] === '-') continue;
    const tty = match[1].startsWith('/dev/') ? match[1] : `/dev/${match[1]}`;
    clients.push({ tty, target: match[2].trim() });
  }
  return clients;
}

// Whether an attach target names this session, by the rules `claude attach` uses.
function attachNames(target, session) {
  const wanted = target.toLowerCase();
  return (
    wanted === session.id.toLowerCase() ||
    wanted === session.sessionId.toLowerCase() ||
    (wanted.length >= 4 && session.sessionId.toLowerCase().startsWith(wanted)) ||
    String(session.name || '').toLowerCase().includes(wanted)
  );
}

// `ps -o pid=,tty=` prints "  4540 ttys012"; a process with no terminal prints "??".
export function parsePsTtys(output) {
  const ttys = new Map();
  for (const line of output.split('\n')) {
    const match = line.trim().match(/^(\d+)\s+(\S+)$/);
    if (!match || match[2] === '??' || match[2] === '-') continue;
    ttys.set(Number(match[1]), match[2].startsWith('/dev/') ? match[2] : `/dev/${match[2]}`);
  }
  return ttys;
}

// One pane per line: "<pane_id>\t<pane_tty>\t<label>".
export function parseTmuxPanes(output) {
  const panes = new Map();
  for (const line of output.split('\n')) {
    const [id, tty, label] = line.split('\t');
    if (id && tty) panes.set(tty, { id, label: label || id });
  }
  return panes;
}

// One client per line: "<client_activity>\t<client_tty>". Returns the most recently used.
export function pickTmuxClient(output) {
  let best = null;
  for (const line of output.split('\n')) {
    const [activity, tty] = line.split('\t');
    if (!tty) continue;
    const at = Number(activity) || 0;
    if (!best || at > best.at) best = { at, tty };
  }
  return best ? best.tty : null;
}

// Invariant: a card may only point at a terminal that shows this very session: the tty of
// its own live pid, or, for a background session, the tty of a `claude attach` naming it
// and no other live session. (A background session's own tty belongs to Claude Code's
// background service and no window ever shows it.) Derived on every poll, never stored or
// sent by the page.
export function locate(sessions, ttys, panes, attaches = []) {
  return sessions.map((session) => {
    let tty = session.pid ? ttys.get(session.pid) || null : null;
    if (session.kind === 'background') {
      const client = attaches.find(
        (item) => attachNames(item.target, session) && sessions.filter((other) => attachNames(item.target, other)).length === 1,
      );
      tty = client ? client.tty : null;
    }
    const pane = tty ? panes.get(tty) || null : null;
    return {
      ...session,
      tty,
      pane: pane ? pane.id : null,
      location: pane ? `tmux ${pane.label}` : tty ? tty.replace('/dev/', '') : null,
    };
  });
}

// `ps -A -o pid=,ppid=,rss=` prints "  4540     1  412880": every process, its parent, and its
// resident memory in KiB. Returns pid -> { ppid, rss } with rss in bytes.
export function parsePsTree(output) {
  const processes = new Map();
  for (const line of output.split('\n')) {
    const match = line.trim().match(/^(\d+)\s+(\d+)\s+(\d+)$/);
    if (match) processes.set(Number(match[1]), { ppid: Number(match[2]), rss: Number(match[3]) * 1024 });
  }
  return processes;
}

// Resident memory of each pid's whole process tree: the session's own process plus every
// descendant (MCP servers, shells, tool processes), in bytes. A pid that is not in the table
// is absent from the result: its memory is unknown, not zero.
export function treeMemory(processes, pids) {
  const children = new Map();
  for (const [pid, { ppid }] of processes) {
    if (!children.has(ppid)) children.set(ppid, []);
    children.get(ppid).push(pid);
  }
  const totals = new Map();
  for (const root of pids) {
    if (!processes.has(root)) continue;
    let bytes = 0;
    const seen = new Set();
    const stack = [root];
    while (stack.length > 0) {
      const pid = stack.pop();
      if (seen.has(pid)) continue; // pid 0 lists itself as its own parent
      seen.add(pid);
      bytes += processes.get(pid)?.rss || 0;
      stack.push(...(children.get(pid) || []));
    }
    totals.set(root, bytes);
  }
  return totals;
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

// Reads the file the status line script writes for a session (see README, "Context percent").
// Claude Code itself computes the percentage, so it is exact for whatever window the session has.
export function readStatusFile(text) {
  let status;
  try {
    status = JSON.parse(text);
  } catch {
    return null; // caught mid-write or damaged: treated as absent
  }
  const percent = status?.context_window?.used_percentage;
  if (typeof percent !== 'number' || !Number.isFinite(percent)) return null;
  return { contextPercent: Math.min(100, Math.max(0, Math.round(percent))) };
}

// Adds the optional card details. Each is null when it could not be read: a card must still
// render for a session with no git repository or no readable transcript.
// Memory (bytes) is keyed by pid, disk (bytes) by session id.
export function withDetails(sessions, branches, transcripts, statuses = new Map(), memory = new Map(), disks = new Map()) {
  return sessions.map((session) => {
    const transcript = transcripts.get(session.sessionId) || {};
    const status = statuses.get(session.sessionId) || {};
    return {
      ...session,
      branch: branches.get(session.cwd) || null,
      model: transcript.model || null,
      effort: transcript.effort || null,
      contextTokens: transcript.contextTokens ?? null,
      contextPercent: status.contextPercent ?? null,
      lastText: transcript.lastText ?? null,
      lastActiveAt: transcript.lastActiveAt ?? null,
      // Two significant figures: RSS moves by a few MB every poll, and an exact number would
      // make every snapshot new, so the server would push one to the page every few seconds.
      memoryBytes: session.pid && memory.has(session.pid) ? Number(memory.get(session.pid).toPrecision(2)) : null,
      diskBytes: disks.get(session.sessionId) ?? null,
    };
  });
}

// ---- Past sessions: search ---------------------------------------------------------------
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

const SNIPPET_SIDE = 60; // characters of context kept on each side of a match

const spaced = (text) => text.replace(/\s+/g, ' '); // like oneLine, but keeps the ends

// Context around a match, within the conversation: never reaching back into the header.
function snippetAt(text, index, length, from, to) {
  const start = Math.max(from, index - SNIPPET_SIDE);
  const end = Math.min(to, index + length + SNIPPET_SIDE);
  return {
    before: (start > from ? '…' : '') + spaced(text.slice(start, index)).trimStart(),
    match: spaced(text.slice(index, index + length)),
    after: spaced(text.slice(index + length, end)).trimEnd() + (end < to ? '…' : ''),
  };
}

// What a search matches besides the conversation: title, session id, folder and branch. A
// snippet is only ever taken from the conversation after it.
function headerOf(entry) {
  return `${entry.title}\n${entry.sessionId}\n${entry.cwd}\n${entry.branch}\n`;
}

// Lower case that keeps every index in place: a character whose lower case is longer (İ
// becomes i plus a combining dot) is kept as it is, so a match found in the folded text cuts
// the original text at the same place.
export function foldCase(text) {
  const lower = text.toLowerCase();
  if (lower.length === text.length) return lower;
  return text.replace(/[\s\S]/gu, (char) => {
    const folded = char.toLowerCase();
    return folded.length === char.length ? folded : char;
  });
}

// Sessions whose title, id, folder, branch or words contain the query (one phrase, any case).
// A match in the title or id ranks first; within a rank, newest first. The latest match in
// the conversation comes as a snippet (none when only the header matched: the result shows
// that anyway). An empty query lists the newest.
// Each entry: { sessionId, title, cwd, branch, startedAt, lastAt, text }.
export function searchTranscripts(entries, query, { limit = 50 } = {}) {
  const needle = foldCase(String(query || '').trim());
  const found = [];
  for (const entry of entries) {
    const header = headerOf(entry);
    const haystack = (entry.lower ??= foldCase(header + entry.text));
    let matches = 0;
    let last = -1; // the latest match in the conversation, not the header
    if (needle) {
      for (let index = haystack.indexOf(needle); index >= 0; index = haystack.indexOf(needle, index + needle.length)) {
        matches += 1;
        if (index >= header.length) last = index;
      }
      if (matches === 0) continue;
    }
    // A match in the title or the session id ranks above one only in the folder, branch or
    // conversation; within each rank, newest first.
    const top = !needle || foldCase(`${entry.title}\n${entry.sessionId}`).includes(needle);
    found.push({ entry, matches, last, rank: top ? 0 : 1 });
  }
  found.sort((a, b) => a.rank - b.rank || (b.entry.lastAt || 0) - (a.entry.lastAt || 0));
  return {
    total: found.length,
    results: found.slice(0, limit).map(({ entry, matches, last }) => {
      const offset = headerOf(entry).length; // where the conversation starts in the haystack
      return {
        sessionId: entry.sessionId,
        title: entry.title,
        cwd: entry.cwd,
        branch: entry.branch,
        startedAt: entry.startedAt,
        lastAt: entry.lastAt,
        matches,
        snippet: last >= 0 ? snippetAt(entry.text, last - offset, needle.length, 0, entry.text.length) : null,
      };
    }),
  };
}
