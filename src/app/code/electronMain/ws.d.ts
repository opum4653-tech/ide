/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

declare module "ws" {
  class WebSocket {
    constructor(url: string);
    static readonly OPEN: number;
    static readonly CONNECTING: number;
    readonly OPEN: number;
    readonly CONNECTING: number;
    readonly readyState: number;
    on(event: string, listener: (...args: any[]) => void): this;
    once(event: string, listener: (...args: any[]) => void): this;
    off(event: string, listener: (...args: any[]) => void): this;
    send(data: string): void;
    close(code?: number, reason?: string): void;
    terminate(): void;
  }

  class WebSocketServer {
    constructor(options?: { noServer?: boolean; host?: string; port?: number; maxPayload?: number });
    on(event: string, listener: (...args: any[]) => void): this;
    once(event: string, listener: (...args: any[]) => void): this;
    off(event: string, listener: (...args: any[]) => void): this;
    address(): { port?: number } | string | null;
    handleUpgrade(request: any, socket: any, head: Buffer, callback: (socket: WebSocket) => void): void;
    close(callback?: (error?: Error) => void): void;
  }

  export { WebSocketServer };
  export default WebSocket;
}
