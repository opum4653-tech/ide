/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

export function gitRemoteWebUrl(remoteUrl: string): string {
  if (remoteUrl.startsWith("git@")) {
    return `https://${remoteUrl
      .slice(4)
      .replace(":", "/")
      .replace(/\.git$/u, "")}`;
  }

  if (remoteUrl.startsWith("ssh://")) {
    try {
      const url = new URL(remoteUrl);
      if (!url.hostname) return remoteUrl;
      const path = url.pathname.replace(/\.git$/u, "");
      return `https://${url.hostname}${path}`.replace(/\/$/u, "");
    } catch {
      return remoteUrl;
    }
  }

  if (remoteUrl.startsWith("http://") || remoteUrl.startsWith("https://")) {
    return remoteUrl.replace(/\.git$/u, "");
  }

  return remoteUrl;
}
