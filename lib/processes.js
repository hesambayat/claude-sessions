// The process table: which terminal each session's process is on, who runs `claude attach`,
// and how much memory each session's process tree holds. One `ps` call per poll.

import { run } from './run.js';

// Everything a poll needs from the process table, from one `ps` call, so the cost does not
// grow with the number of sessions:
// - ttys: pid -> its terminal;
// - attaches: terminals running `claude attach <target>`;
// - memory: resident memory of each of `pids`' process tree, in bytes.
// If ps fails, none of it is known.
export async function processTable(pids) {
  const output = await run('ps', ['-A', '-o', 'pid=,ppid=,rss=,tty=,command=']).catch(() => '');
  const rows = output
    .split('\n')
    .map((line) => line.trim().match(/^(\d+)\s+(\d+)\s+(\d+)\s+(\S+)\s+(.*)$/))
    .filter(Boolean);
  // Each parser reads the columns it was written for.
  const columns = (pick) => rows.map(pick).join('\n');
  return {
    ttys: parsePsTtys(columns((row) => `${row[1]} ${row[4]}`)),
    attaches: parseAttachClients(columns((row) => `${row[4]} ${row[5]}`)),
    memory: treeMemory(parsePsTree(columns((row) => `${row[1]} ${row[2]} ${row[3]}`)), pids),
  };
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
