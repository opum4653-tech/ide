/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

export interface ClientCapabilities {
  elicitation: boolean;
  sampling: boolean;
  roots: boolean;
}

export const DEFAULT_CAPABILITIES: ClientCapabilities = {
  elicitation: true,
  sampling: true,
  roots: true,
};

export const CAPABILITY_NAMES = ["elicitation", "sampling", "roots"] as const;
export type CapabilityName = (typeof CAPABILITY_NAMES)[number];

export function hasCapability(caps: ClientCapabilities, name: CapabilityName): boolean {
  return !!caps[name];
}

export function serializeCapabilities(caps: ClientCapabilities): Record<string, unknown> {
  return {
    elicitation: caps.elicitation ? {} : undefined,
    sampling: caps.sampling ? {} : undefined,
    roots: { listChanged: true },
  };
}

export interface ElicitRequest {
   
  message: string;
   
  requestedSchema?: Record<string, unknown>;
}

export interface ElicitResponse {
   
  fields?: Record<string, unknown>;
   
  cancelled?: boolean;
}

export interface SamplingRequest {
   
  messages: Array<{ role: "user" | "assistant"; content: { type: "text"; text: string } }>;
   
  modelHint?: string;
   
  maxTokens?: number;
}

export interface SamplingResponse {
   
  text: string;
   
  model?: string;
   
  cancelled?: boolean;
}

export interface RootsResponse {
   
  roots: Array<{ uri: string; name?: string }>;
}

export type ElicitHandler = (req: ElicitRequest) => Promise<ElicitResponse>;
 
export type SamplingHandler = (req: SamplingRequest) => Promise<SamplingResponse>;
 
export type RootsHandler = () => Promise<RootsResponse>;

interface CapabilityHandlers {
  elicitation?: ElicitHandler;
  sampling?: SamplingHandler;
  roots?: RootsHandler;
}

const handlers: CapabilityHandlers = {};

export function registerElicitHandler(h: ElicitHandler): void {
  handlers.elicitation = h;
}
 
export function registerSamplingHandler(h: SamplingHandler): void {
  handlers.sampling = h;
}
 
export function registerRootsHandler(h: RootsHandler): void {
  handlers.roots = h;
}

export function resetCapabilityHandlers(): void {
  handlers.elicitation = undefined;
  handlers.sampling = undefined;
  handlers.roots = undefined;
}

export async function handleElicit(
  req: ElicitRequest,
  deps: { fallback?: ElicitHandler } = {},
): Promise<ElicitResponse> {
  const h = handlers.elicitation ?? deps.fallback;
  if (h) return h(req);
   
  return { cancelled: true };
}

export async function handleSampling(
  req: SamplingRequest,
  deps: { fallback?: SamplingHandler } = {},
): Promise<SamplingResponse> {
  const h = handlers.sampling ?? deps.fallback;
  if (h) return h(req);
   
  return { text: "", cancelled: true };
}

export async function handleRoots(
  deps: { fallback?: RootsHandler } = {},
): Promise<RootsResponse> {
  const h = handlers.roots ?? deps.fallback;
  if (h) return h();
  return { roots: [] };
}

export async function dispatchCapabilityRequest(
  method: "elicitation" | "sampling" | "roots",
  params: unknown,
  deps: { fallbackElicit?: ElicitHandler; fallbackSampling?: SamplingHandler; fallbackRoots?: RootsHandler } = {},
): Promise<ElicitResponse | SamplingResponse | RootsResponse> {
  switch (method) {
    case "elicitation":
      return handleElicit(params as ElicitRequest, { fallback: deps.fallbackElicit });
    case "sampling":
      return handleSampling(params as SamplingRequest, { fallback: deps.fallbackSampling });
    case "roots":
      return handleRoots({ fallback: deps.fallbackRoots });
  }
}
