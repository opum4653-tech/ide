 

















export function isCurrentSessionPath(
  state: {
    session?: { sessionManager: { getSessionFile(): string | undefined } } | null;
    cwd?: string | null;
  },
  sessionPath: string | undefined,
  cwd: string | undefined,
): boolean {
  if (!sessionPath || !state.session || (cwd && cwd !== state.cwd)) return false;
  return state.session.sessionManager.getSessionFile() === sessionPath;
}
