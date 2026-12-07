// Starting another program. Every module that runs one goes through run(): arguments are
// always passed as an array (never through a shell), so this is the one place to look.

import { execFile } from 'node:child_process';

/** A command's error as one short line for the page: its stderr, else its message. */
export function errorText(error, max = 300) {
  return String(error.stderr || error.message).trim().slice(0, max);
}

export function run(file, args, timeout = 5000) {
  return new Promise((resolve, reject) => {
    execFile(file, args, { timeout, maxBuffer: 4 * 1024 * 1024 }, (error, stdout, stderr) => {
      if (error) {
        // Both kept: some commands print good rows and still exit non-zero (ps with a gone pid).
        error.stdout = stdout;
        error.stderr = stderr;
        reject(error);
      } else {
        resolve(stdout);
      }
    });
  });
}
