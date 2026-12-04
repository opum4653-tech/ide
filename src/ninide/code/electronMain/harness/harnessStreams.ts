/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { randomUUID } from "node:crypto";
import WebSocket from "ws";
import { RpcId } from "@ninide/plugin-host";
import { issueHarnessResumeToken, type HarnessResumeCursor } from "./harnessResumeToken";
import { harnessRpcIdentity } from "./harnessRpcStore";
import { isBenignSocketClose } from "./harnessServerBenignError";
import {
  cursorGapFrame,
  cursorGapFrames,
  frameEnvelope,
  pluginFrames,
  recordAfterCursor,
  recordSessionId,
  recordSessionSequence,
  sessionFrameForRecord,
} from "./harnessFrames";
import {
  RESUME_TOKEN_SESSION_LIMIT,
  type Downlink,
  type DownlinkFrame,
  type Frame,
  type HarnessServerConfig,
  type SseDownlink,
} from "./harnessTypes";

export class HarnessStreamHub {
  readonly downlinks = new Set<Downlink>();
  readonly sseDownlinks = new Set<SseDownlink>();

  constructor(
    private readonly config: HarnessServerConfig,
    private readonly authToken: string,
  ) {}

  closeAll(): void {
    for (const downlink of this.downlinks) downlink.socket.terminate();
    this.downlinks.clear();
    for (const downlink of this.sseDownlinks) downlink.response.end();
    this.sseDownlinks.clear();
  }

  send(downlink: Downlink, item: DownlinkFrame): void {
    if (downlink.socket.readyState !== WebSocket.OPEN) return;
    try {
      downlink.socket.send(
        JSON.stringify(frameEnvelope(item.frame, item.rpcId ? RpcId(item.rpcId) : RpcId(randomUUID()), item.sequence)),
      );
    } catch (error) {
      if (!isBenignSocketClose(error)) console.error("[ninide-harness] send failed:", error);
    }
  }

  sendSse(downlink: SseDownlink, item: DownlinkFrame): void {
    if (downlink.closed || downlink.response.writableEnded) return;
    try {
      downlink.response.write(
        `data: ${JSON.stringify(frameEnvelope(item.frame, item.rpcId ? RpcId(item.rpcId) : RpcId(randomUUID()), item.sequence))}\n\n`,
      );
    } catch (error) {
      if (!isBenignSocketClose(error)) console.error("[ninide-harness] SSE send failed:", error);
    }
  }

  broadcast(kind: "mux" | "host", frame: Frame, rpcId?: string, sequence?: number): void {
    for (const downlink of this.downlinks) {
      if (downlink.kind !== kind || downlink.socket.readyState !== WebSocket.OPEN) continue;
      const item = { frame, ...(rpcId ? { rpcId } : {}), ...(typeof sequence === "number" ? { sequence } : {}) };
      if (downlink.replaying) downlink.pending.push(item);
      else this.send(downlink, item);
    }
    for (const downlink of this.sseDownlinks) {
      if (downlink.kind !== kind || downlink.closed || downlink.response.writableEnded) continue;
      const item = { frame, ...(rpcId ? { rpcId } : {}), ...(typeof sequence === "number" ? { sequence } : {}) };
      if (downlink.replaying) downlink.pending.push(item);
      else this.sendSse(downlink, item);
    }
  }

  async replay(downlink: Downlink): Promise<void> {
    if (downlink.kind === "mux") {
      const baselines = await (this.config.agent.sessionBaselines?.() ?? this.sessionBaselinesFromEvents());
      const records = this.config.agent.pluginEvents({ limit: 2000 });
      for (const baseline of baselines) {
        if (downlink.socket.readyState !== WebSocket.OPEN) return;
        this.send(downlink, {
          frame: { type: "session/subscribed", sessionId: baseline.sessionId, lastSeq: baseline.lastSeq, snapshot: true },
          rpcId: RpcId(`subscribed-${baseline.sessionId}`),
        });
        const projection = await this.config.agent.sessionProjectionBaseline?.(baseline.sessionId);
        if (projection) {
          for (const [key, value] of Object.entries(projection.values)) {
            this.send(downlink, {
              frame: { type: "session/projection", sessionId: baseline.sessionId, key, value, seq: projection.asOfSeq, snapshot: true },
              rpcId: RpcId(`projection-${baseline.sessionId}-${key}`),
              sequence: projection.asOfSeq,
            });
          }
        }
        const jobs = this.config.agent.listSessionJobs?.(baseline.sessionId);
        if (this.config.agent.listSessionJobs) {
          this.send(downlink, {
            frame: { type: "session/jobs", sessionId: baseline.sessionId, jobs: jobs ?? [] },
            rpcId: RpcId(`jobs-${baseline.sessionId}`),
          });
        }
      }
      for (const gap of cursorGapFrames(baselines, downlink.sinceSessions, records)) {
        if (downlink.socket.readyState !== WebSocket.OPEN) return;
        this.send(downlink, { frame: cursorGapFrame(gap, records), rpcId: RpcId(`cursor-gap-${gap.sessionId}`) });
      }
    }
    const records = this.config.agent.pluginEvents({ limit: 2000 }).filter((record) => recordAfterCursor(record, downlink, downlink.kind));
    for (const record of records) {
      if (downlink.socket.readyState !== WebSocket.OPEN) return;
      const frame = downlink.kind === "mux"
        ? (record.type === "session/projection" ? pluginFrames(record, this.config.agent).mux : sessionFrameForRecord(record) ?? pluginFrames(record, this.config.agent).mux)
        : pluginFrames(record, this.config.agent).host;
      const frameSequence = downlink.kind === "mux" ? recordSessionSequence(record) : record.sequence;
      if (frame) this.send(downlink, { frame, rpcId: RpcId(`replay-${record.sequence}`), sequence: frameSequence });
    }
    downlink.replaying = false;
    const pending = downlink.pending.splice(0);
    pending.sort((left, right) => (left.sequence ?? Number.MAX_SAFE_INTEGER) - (right.sequence ?? Number.MAX_SAFE_INTEGER));
    for (const item of pending) this.send(downlink, item);
    await this.sendResume(downlink);
  }

  async replaySse(downlink: SseDownlink): Promise<void> {
    if (downlink.kind === "mux") {
      const baselines = await (this.config.agent.sessionBaselines?.() ?? this.sessionBaselinesFromEvents());
      const records = this.config.agent.pluginEvents({ limit: 2000 });
      for (const baseline of baselines) {
        if (downlink.closed || downlink.response.writableEnded) return;
        this.sendSse(downlink, {
          frame: { type: "session/subscribed", sessionId: baseline.sessionId, lastSeq: baseline.lastSeq, snapshot: true },
          rpcId: RpcId(`subscribed-${baseline.sessionId}`),
        });
        const projection = await this.config.agent.sessionProjectionBaseline?.(baseline.sessionId);
        if (projection) {
          for (const [key, value] of Object.entries(projection.values)) {
            this.sendSse(downlink, {
              frame: { type: "session/projection", sessionId: baseline.sessionId, key, value, seq: projection.asOfSeq, snapshot: true },
              rpcId: RpcId(`projection-${baseline.sessionId}-${key}`),
              sequence: projection.asOfSeq,
            });
          }
        }
      }
      for (const gap of cursorGapFrames(baselines, downlink.sinceSessions, records)) {
        if (downlink.closed || downlink.response.writableEnded) return;
        this.sendSse(downlink, { frame: cursorGapFrame(gap, records), rpcId: RpcId(`cursor-gap-${gap.sessionId}`) });
      }
    }
    const records = this.config.agent.pluginEvents({ limit: 2000 }).filter((record) => recordAfterCursor(record, downlink, downlink.kind));
    for (const record of records) {
      if (downlink.closed || downlink.response.writableEnded) return;
      const frame = downlink.kind === "mux"
        ? (record.type === "session/projection" ? pluginFrames(record, this.config.agent).mux : sessionFrameForRecord(record) ?? pluginFrames(record, this.config.agent).mux)
        : pluginFrames(record, this.config.agent).host;
      const frameSequence = downlink.kind === "mux" ? recordSessionSequence(record) : record.sequence;
      if (frame) this.sendSse(downlink, { frame, rpcId: RpcId(`replay-${record.sequence}`), sequence: frameSequence });
    }
    downlink.replaying = false;
    const pending = downlink.pending.splice(0);
    pending.sort((left, right) => (left.sequence ?? Number.MAX_SAFE_INTEGER) - (right.sequence ?? Number.MAX_SAFE_INTEGER));
    for (const item of pending) this.sendSse(downlink, item);
    await this.sendResumeSse(downlink);
  }

  private async resumeCursor(): Promise<HarnessResumeCursor> {
    const records = this.config.agent.pluginEvents({ limit: 2000 });
    const baselines = await (this.config.agent.sessionBaselines?.() ?? this.sessionBaselinesFromEvents());
    const sortedBaselines = [...baselines].sort((left, right) => right.lastSeq - left.lastSeq);
    const cappedBaselines = sortedBaselines.slice(0, RESUME_TOKEN_SESSION_LIMIT);
    const droppedCount = sortedBaselines.length - cappedBaselines.length;
    const sessions = Object.fromEntries(cappedBaselines.map((entry) => [entry.sessionId, entry.lastSeq]));
    const sequence = records.reduce<number | undefined>((maximum, record) => Math.max(maximum ?? record.sequence, record.sequence), undefined);
    if (droppedCount > 0) return sequence === undefined ? {} : { sequence };
    return { ...(sequence === undefined ? {} : { sequence }), ...(Object.keys(sessions).length ? { sessions } : {}) };
  }

  private resumeToken(cursor: HarnessResumeCursor, clientIdentity?: string): string | undefined {
    const secret = this.config.resumeTokenSecret ?? this.authToken;
    if (!secret) return undefined;
    return issueHarnessResumeToken(secret, this.config.resumeTokenIdentity ?? harnessRpcIdentity(this.authToken), cursor, 24 * 60 * 60 * 1000, Date.now(), clientIdentity);
  }

  private async sendResume(downlink: Downlink): Promise<void> {
    const cursor = await this.resumeCursor();
    const token = this.resumeToken(cursor, downlink.clientIdentity);
    if (!token || downlink.socket.readyState !== WebSocket.OPEN) return;
    this.send(downlink, { frame: { type: "connection/resume", token, cursor }, rpcId: RpcId(`resume-${Date.now()}`) });
  }

  private async sendResumeSse(downlink: SseDownlink): Promise<void> {
    const cursor = await this.resumeCursor();
    const token = this.resumeToken(cursor, downlink.clientIdentity);
    if (!token || downlink.closed || downlink.response.writableEnded) return;
    this.sendSse(downlink, { frame: { type: "connection/resume", token, cursor }, rpcId: RpcId(`resume-${Date.now()}`) });
  }

  private sessionBaselinesFromEvents(): Array<{ sessionId: string; lastSeq: number }> {
    const baselines = new Map<string, number>();
    for (const record of this.config.agent.pluginEvents({ limit: 2000 })) {
      const sessionId = recordSessionId(record);
      if (!sessionId) continue;
      baselines.set(sessionId, Math.max(baselines.get(sessionId) ?? -1, recordSessionSequence(record)));
    }
    return [...baselines.entries()].map(([sessionId, lastSeq]) => ({ sessionId, lastSeq }));
  }
}
