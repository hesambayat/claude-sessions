// Session ids, the one shape of outside data that ever reaches a command line or a file name.

/** A session id or short id as Claude Code writes them: the only shape ever passed on to a command or a path. */
export const SESSION_ID = /^\w[\w-]*$/; // never a leading '-': it would read as an option
