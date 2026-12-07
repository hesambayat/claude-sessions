// The branch each session's folder is on, read from git's own files rather than by running git.

import { readFile, stat } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';

// The git HEAD file that governs a folder: `.git/HEAD` in it or the nearest folder above, or,
// in a worktree or submodule, the HEAD of the git dir its `.git` file names.
async function gitHeadFile(cwd) {
  for (let folder = cwd; ; folder = dirname(folder)) {
    const dotGit = join(folder, '.git');
    const info = await stat(dotGit).catch(() => null);
    if (info?.isDirectory()) return join(dotGit, 'HEAD');
    if (info?.isFile()) {
      const pointer = (await readFile(dotGit, 'utf8')).match(/^gitdir:\s*(.+)$/m);
      return pointer ? join(resolve(folder, pointer[1].trim()), 'HEAD') : null;
    }
    if (dirname(folder) === folder) return null;
  }
}

// Current branch of each distinct folder ({ branch, worktree }): a short commit id when HEAD
// is detached, and worktree when the folder is a linked worktree (`git worktree add`, or a
// session started with --worktree). Read from the HEAD file instead of starting git once or
// twice per folder on every poll. A folder that is not in a git repository is absent.
export async function gitBranches(cwds) {
  const branches = new Map();
  await Promise.all(
    [...new Set(cwds)].filter(Boolean).map(async (cwd) => {
      try {
        const headFile = await gitHeadFile(cwd);
        const head = (await readFile(headFile, 'utf8')).trim();
        const branch = head.match(/^ref:\s*refs\/heads\/(.+)$/)?.[1] ?? (/^[0-9a-f]{40,}$/.test(head) ? head.slice(0, 7) : '');
        // A linked worktree's HEAD lives in <repository>/.git/worktrees/<name>/.
        const worktree = /[/\\]\.git[/\\]worktrees[/\\][^/\\]+[/\\]HEAD$/.test(headFile);
        if (branch) branches.set(cwd, { branch, worktree });
      } catch {
        // Not a repository, or unreadable: no branch.
      }
    }),
  );
  return branches;
}
