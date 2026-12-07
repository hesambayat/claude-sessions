// Matching a query against past sessions. Pure: the index it searches comes from past.js.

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
