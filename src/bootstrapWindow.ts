/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Adapted from VS Code's .
 *  Licensed under the MIT License. See LICENSE.txt in the repo root / src/app/base/LICENSE.txt.
 *--------------------------------------------------------------------------------------------*/

import { getNLSLanguage, setNLSMessages } from "./app/nls";

export interface IWindowBootstrapOptions {
  readonly title?: string;
  readonly language?: string;
  readonly messages?: Record<string, string>;
}

export function bootstrapWindow(options: IWindowBootstrapOptions = {}): { language: string } {
  const language = options.language ?? getNLSLanguage() ?? "en";
  setNLSMessages(options.messages ?? {}, language);
  if (typeof document !== "undefined" && options.title && !document.title) {
    document.title = options.title;
  }
  return { language };
}
