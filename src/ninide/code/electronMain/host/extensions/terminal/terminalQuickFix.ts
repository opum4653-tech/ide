/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

/**
 * Ported concept from VS Code Copilot Chat (`terminalQuickFix.tsx` & `terminalFixGenerator.ts`):
 * analyzes failing command output and returns concrete remediation steps.
 */
export function analyzeTerminalFailure(command: string, outputText: string, exitCode?: number): string {
  const combined = `${command}\n${outputText}`.toLowerCase();

  if (combined.includes("running scripts is disabled on this system") || combined.includes("ps1 cannot be loaded")) {
    return "PowerShell execution policy blocked script invocation. Run the underlying JS entry via `node ./node_modules/...` directly instead of `.ps1` wrappers.";
  }
  if (combined.includes("eaddrinuse") || combined.includes("address already in use")) {
    return "Target port is already in use by another process. Run `portCheck` to identify the owning PID cleanly before restarting.";
  }
  if (combined.includes("enoent") || combined.includes("cannot find the path specified") || combined.includes("is not recognized as an internal or external command")) {
    return "Missing file, path, or binary on PATH. Check `cwd`, verify local `./node_modules/.bin`, and read `package.json` scripts first.";
  }
  if (/ts\d{4}:/i.test(outputText)) {
    return "TypeScript compiler diagnostic reported above. Inspect the exact file/line diagnostic with `read` or `astTypecheck` before retrying the build.";
  }
  if (combined.includes("cannot find module") || combined.includes("err_module_not_found")) {
    return "Module resolution error. Verify relative import spelling, `tsconfig.json` path aliases, and workspace package exports.";
  }
  if (combined.includes("timed out") || combined.includes("hook timed out")) {
    return "Command/test timed out under load. Re-run targeting the single relevant test file or increase timeout bounds.";
  }
  if (typeof exitCode === "number" && exitCode !== 0) {
    return `Command exited with code ${exitCode}. Inspect the first stderr error line above and verify prerequisites before retrying.`;
  }
  return "";
}
