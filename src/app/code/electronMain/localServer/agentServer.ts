/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { randomBytes, timingSafeEqual } from "node:crypto";
import WebSocket, { WebSocketServer } from "ws";
import { createRpcId, parseRpcMessage, rpcError, rpcValue, type ClientRequest, type ClientResponse } from "@app/pluginHost";
import { attachRemoteRelayWebSocket } from "@app/collaborationNetwork";
import type { DeepSeekConnectionDispatchContext } from "../../../platform/agent/node/process/agentService";
import { cleanupSessionScratchDir } from "../../../platform/agent/node/tools/fs/workspace/scratchWorkspace";
import { harnessRpcIdentity } from "./serverRpcStore";
import { HarnessRpcLedger } from "./serverRecovery";
import { HarnessStreamHub } from "./serverStreams";
import {
  applyCorsHeaders,
  json,
  parseSince,
  pluginFrames,
  readJsonBody,
  requestAuthority,
  resumeSince,
  sessionFrame,
} from "./serverFrames";
import type {
  Downlink,
  HarnessServerAddress,
  HarnessServerConfig,
  HarnessSessionCursor,
  SseDownlink,
} from "./serverTypes";

export type { HarnessServerAddress, HarnessServerAgent, HarnessServerConfig, HarnessSessionCursor } from "./serverTypes";

let activeAddress: HarnessServerAddress | undefined;
let activeServer: HarnessServer | undefined;

export function getHarnessServerAddress(): HarnessServerAddress | undefined {
  return activeAddress;
}

export function setActiveHarnessServer(server: HarnessServer | undefined): void {
  activeServer = server;
  activeAddress = server ? server.address() : undefined;
}

export function getActiveHarnessServer(): HarnessServer | undefined {
  return activeServer;
}

export class HarnessServer {
  private readonly server: Server;
  private readonly websocketServer = new WebSocketServer({ noServer: true, maxPayload: 8 * 1024 * 1024 });
  private readonly disposers: Array<() => void> = [];
  private addressValue: HarnessServerAddress | undefined;
  private readonly authToken: string;
  private readonly streams: HarnessStreamHub;
  private readonly ledger: HarnessRpcLedger;

  constructor(private readonly config: HarnessServerConfig) {
    this.authToken =
      typeof config.authToken === "string" && config.authToken.trim().length > 0
        ? config.authToken.trim()
        : randomBytes(24).toString("hex");
    this.streams = new HarnessStreamHub(config, this.authToken);
    this.ledger = new HarnessRpcLedger(config, this.authToken);
    this.server = createServer((req, res) => { void this.handleHttp(req, res); });
    this.server.on("upgrade", (req, socket, head) => this.handleUpgrade(req, socket, head));
    this.disposers.push(this.config.agent.onEvent((event) => {
      const globalSequence = (event as unknown as { sequence?: unknown }).sequence;
      const sessionSequence = (event as unknown as { sessionSequence?: unknown }).sessionSequence;
      const muxSequence = typeof sessionSequence === "number"
        ? sessionSequence
        : typeof globalSequence === "number" ? globalSequence : undefined;
      const frame = sessionFrame(
        event,
        typeof sessionSequence === "number" ? sessionSequence : undefined,
        typeof globalSequence === "number" ? globalSequence : undefined,
      );
      if (frame) this.streams.broadcast("mux", frame, typeof muxSequence === "number" ? `event-${muxSequence}` : undefined, muxSequence);
    }));
    this.disposers.push(this.config.agent.onPluginEvent((event) => {
      const frames = pluginFrames(event, this.config.agent);
      const sequence = typeof event.sequence === "number" ? event.sequence : undefined;
      const muxSequence = typeof event.sessionSequence === "number" ? event.sessionSequence : sequence;
      if (frames.mux) this.streams.broadcast("mux", frames.mux, frames.rpcId, muxSequence);
      if (frames.host) {
        if (frames.host.type === "host/session-removed") this.releaseSessionLifecycle(frames.host.sessionId);
        this.streams.broadcast("host", frames.host, frames.rpcId, sequence);
      }
    }));
  }

  async start(): Promise<HarnessServerAddress> {
    if (this.addressValue) return this.addressValue;
    await this.ledger.rpcCacheReady;
    const host = this.config.host ?? "127.0.0.1";
    const port = this.config.port ?? 0;
    await new Promise<void>((resolve, reject) => {
      const onError = (error: Error) => { this.server.off("listening", onListening); reject(error); };
      const onListening = () => { this.server.off("error", onError); resolve(); };
      this.server.once("error", onError);
      this.server.once("listening", onListening);
      this.server.listen(port, host);
    });
    const address = this.server.address();
    if (!address || typeof address === "string") throw new Error("Harness server did not expose a TCP address");
    this.addressValue = { host, port: address.port, baseUrl: `http://${host}:${address.port}`, token: this.authToken };
    activeAddress = this.addressValue;
    return this.addressValue;
  }

  address(): HarnessServerAddress | undefined { return this.addressValue; }

  async close(): Promise<void> {
    await this.ledger.rpcPersistQueue;
    this.disposers.splice(0).forEach((dispose) => dispose());
    this.streams.closeAll();
    this.releaseAllSessionsLifecycle();
    const closedAddress = this.addressValue;
    this.websocketServer.close();
    this.server.closeAllConnections?.();
    await new Promise<void>((resolve) => this.server.close(() => resolve()));
    this.addressValue = undefined;
    if (activeAddress === closedAddress) activeAddress = undefined;
    if (activeServer === this) activeServer = undefined;
  }

  async dispatchRecoveryMethod(
    method: "recovery.list" | "recovery.claim" | "recovery.resolve",
    payload: Record<string, unknown> = {},
    context: DeepSeekConnectionDispatchContext = { authority: "loopback", caller: "app-ui" },
  ): Promise<ReturnType<typeof rpcValue> | ReturnType<typeof rpcError>> {
    const message: ClientRequest = {
      type: "client-request",
      rpcId: createRpcId("recovery-" + method.slice("recovery.".length)),
      method,
      payload: payload as ClientRequest["payload"],
    };
    return this.ledger.dispatchRecovery(message, context);
  }

  recoveryStatus(): { pending: number; uncertain: number; byMethod: Record<string, number> } {
    return this.ledger.recoveryStatus();
  }

  releaseSessionLifecycle(sessionId: string): void {
    this.ledger.releaseSessionLifecycle(sessionId);
    cleanupSessionScratchDir(sessionId);
  }

  releaseAllSessionsLifecycle(): void {
    this.ledger.releaseAllSessionsLifecycle();
  }

  private connectionCursor(url: URL): { sinceSequence?: number; sinceSessions?: HarnessSessionCursor; resumeToken?: string; clientIdentity?: string } {
    const identity = this.config.resumeTokenIdentity ?? harnessRpcIdentity(this.authToken);
    const rawClientIdentity = url.searchParams.get("client") ?? undefined;
    const clientIdentity = rawClientIdentity && /^[A-Za-z0-9._:-]{1,128}$/.test(rawClientIdentity) ? rawClientIdentity : undefined;
    const resumeToken = url.searchParams.get("resume") ?? undefined;
    const resumed = resumeSince(resumeToken ?? null, this.config.resumeTokenSecret ?? this.authToken, identity, clientIdentity);
    if (resumed.sinceSequence !== undefined || resumed.sinceSessions !== undefined) return { ...resumed, ...(resumeToken ? { resumeToken } : {}), ...(clientIdentity ? { clientIdentity } : {}) };
    return { ...parseSince(url.searchParams.get("since")), ...(resumeToken ? { resumeToken } : {}), ...(clientIdentity ? { clientIdentity } : {}) };
  }

  private async handleHttp(req: IncomingMessage, res: ServerResponse): Promise<void> {
    applyCorsHeaders(res, req);
    if (req.method === "OPTIONS") {
      res.writeHead(204, { "content-length": "0" });
      res.end();
      return;
    }
    let requestRpcId: string | undefined;
    try {
      const url = new URL(req.url ?? "/", "http://127.0.0.1");
      if (!url.pathname.startsWith("/api/")) return json(res, 404, { error: "not found" }, req);
      if (!this.authorized(req, url, false)) return json(res, 401, { error: "unauthorized" }, req);
      const streamKind = url.pathname === "/api/events.mux" ? "mux" : url.pathname === "/api/events.host" ? "host" : undefined;
      if (req.method === "GET" && streamKind) return this.handleSse(url, streamKind, req, res);
      if (req.method !== "POST") return json(res, 405, { error: "method not allowed" }, req);
      const body = await readJsonBody(req);
      const message = parseRpcMessage(body);
      requestRpcId = message.rpcId;
      if (url.pathname === "/api/respond") {
        if (message.type !== "client-response") return json(res, 400, { accepted: false, reason: "bad-response" }, req);
        const accepted = this.resolveResponse(message);
        return json(res, 200, { accepted, ...(accepted ? {} : { reason: "not-pending" }) }, req);
      }
      const endpoint = url.pathname.slice("/api/".length);
      if (message.type !== "client-request" || message.method !== endpoint) {
        return json(res, 400, { type: "server-response", rpcId: "rpcId" in message ? message.rpcId : createRpcId("invalid"), result: rpcError(new Error("RPC endpoint mismatch"), "bad-request") }, req);
      }
      if (this.ledger.isRecoveryMethod(message.method)) {
        const result = await this.ledger.dispatchRecovery(message, requestAuthority(req));
        return json(res, 200, { type: "server-response", rpcId: message.rpcId, result }, req);
      }
      const result = await this.ledger.dispatchCached(message, requestAuthority(req));
      return json(res, 200, { type: "server-response", rpcId: message.rpcId, result }, req);
    } catch (error) {
      const status = typeof (error as { statusCode?: unknown })?.statusCode === "number" ? (error as { statusCode: number }).statusCode : 400;
      return json(res, status, { type: "server-response", rpcId: requestRpcId ?? createRpcId("invalid"), result: rpcError(error, "bad-request") }, req);
    }
  }

  private authorized(req: IncomingMessage, url: URL, allowQueryToken = false): boolean {
    const expected = this.authToken;
    if (!expected) return false;
    const bearer = req.headers.authorization?.startsWith("Bearer ") ? req.headers.authorization.slice(7) : undefined;
    const header = req.headers["x-app-harness-token"];
    const supplied =
      bearer ??
      (typeof header === "string" ? header : undefined) ??
      (allowQueryToken ? (url.searchParams.get("token") ?? undefined) : undefined);
    if (typeof supplied !== "string" || supplied.length === 0) return false;
    const a = Buffer.from(supplied, "utf8");
    const b = Buffer.from(expected, "utf8");
    return a.length === b.length && timingSafeEqual(a, b);
  }

  private handleSse(url: URL, kind: "mux" | "host", req: IncomingMessage, res: ServerResponse): void {
    const { sinceSequence, sinceSessions, resumeToken, clientIdentity } = this.connectionCursor(url);
    const downlink: SseDownlink = {
      response: res,
      kind,
      ...(sinceSequence === undefined ? {} : { sinceSequence }),
      ...(sinceSessions === undefined ? {} : { sinceSessions }),
      replaying: true,
      pending: [],
      closed: false,
      ...(resumeToken ? { resumeToken } : {}),
      ...(clientIdentity ? { clientIdentity } : {}),
    };
    applyCorsHeaders(res, req);
    res.writeHead(200, {
      "cache-control": "no-cache, no-transform",
      connection: "keep-alive",
      "content-type": "text/event-stream; charset=utf-8",
      "transfer-encoding": "chunked",
    });
    this.streams.sseDownlinks.add(downlink);
    const close = () => {
      downlink.closed = true;
      this.streams.sseDownlinks.delete(downlink);
    };
    res.on("close", close);
    res.on("error", close);
    res.write(": open\n\n");
    void this.streams.replaySse(downlink);
    void req;
  }

  private resolveResponse(message: ClientResponse): boolean {
    if (!message.result.ok) return this.config.agent.resolveUiRequest(message.rpcId, undefined);
    const value = message.result.value;
    if (!value || typeof value !== "object") return false;
    const payload = value as Record<string, unknown>;
    if (payload.optionId !== undefined || payload.cancelled !== undefined) {
      return this.config.agent.resolveUiRequest(
        message.rpcId,
        payload.cancelled === true || payload.optionId === "deny" ? false
          : payload.optionId === "allow_always" ? { decision: "allow_always" }
            : payload.optionId === "allow",
      );
    }
    const answers = payload.answers && typeof payload.answers === "object" && !Array.isArray(payload.answers) ? payload.answers as Record<string, string | string[]> : {};
    const annotations = payload.annotations && typeof payload.annotations === "object" && !Array.isArray(payload.annotations) ? payload.annotations as Record<string, { preview?: string; notes?: string }> : {};
    return this.config.agent.resolveUiRequest(message.rpcId, { answers, annotations });
  }

  private handleUpgrade(req: IncomingMessage, socket: import("node:stream").Duplex, head: Buffer): void {
    const origin = req.headers.origin;
    if (origin) {
      let allowedOrigin = false;
      try {
        const parsedOrigin = new URL(origin);
        allowedOrigin = parsedOrigin.protocol === "app-file:" && parsedOrigin.hostname === "bundle";
      } catch {
        allowedOrigin = false;
      }
      if (!allowedOrigin) {
        socket.end("HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n");
        return;
      }
    }
    let url: URL;
    try {
      url = new URL(req.url ?? "/", "http://127.0.0.1");
    } catch {
      socket.end("HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n");
      return;
    }
    if (!this.authorized(req, url, true)) {
      socket.end("HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n");
      return;
    }
    const path = url.pathname;
    if (path === "/api/buddy-relay") {
      if (!this.config.buddyRelay) { socket.end("HTTP/1.1 404 Not Found\r\nConnection: close\r\n\r\n"); return; }
      this.websocketServer.handleUpgrade(req, socket, head, (websocket: WebSocket) => {
        attachRemoteRelayWebSocket(websocket, this.config.buddyRelay!);
      });
      return;
    }
    const kind = path === "/api/events.mux" ? "mux" : path === "/api/events.host" ? "host" : undefined;
    if (!kind) { socket.end("HTTP/1.1 404 Not Found\r\nConnection: close\r\n\r\n"); return; }
    this.websocketServer.handleUpgrade(req, socket, head, (websocket: WebSocket) => {
      const { sinceSequence, sinceSessions, resumeToken, clientIdentity } = this.connectionCursor(url);
      const downlink: Downlink = {
        socket: websocket,
        kind,
        ...(sinceSequence === undefined ? {} : { sinceSequence }),
        ...(sinceSessions === undefined ? {} : { sinceSessions }),
        replaying: true,
        pending: [],
        ...(resumeToken ? { resumeToken } : {}),
        ...(clientIdentity ? { clientIdentity } : {}),
      };
      this.streams.downlinks.add(downlink);
      websocket.on("close", () => this.streams.downlinks.delete(downlink));
      websocket.on("error", () => this.streams.downlinks.delete(downlink));
      websocket.on("message", () => websocket.close(1008, "downlink only"));
      setImmediate(() => { void this.streams.replay(downlink); });
    });
  }
}

export async function startHarnessServer(config: HarnessServerConfig): Promise<{ server: HarnessServer; address: HarnessServerAddress }> {
  const server = new HarnessServer(config);
  const address = await server.start();
  return { server, address };
}
