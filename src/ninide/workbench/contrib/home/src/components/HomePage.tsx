/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { HomeHeader } from "./HomeHeader";
import { HomeComposer } from "./HomeComposer";

export function HomePage() {
  const handleSend = (text: string) => {
    console.log("Send:", text);
  };

  return (
    <div className="wb-home-page">
      <HomeHeader />
      <HomeComposer onSend={handleSend} />
    </div>
  );
}
