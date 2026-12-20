/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { z } from "zod"
import type { ArtifactDescriptor, ArtifactKind } from "@app/collaboration-evidence"

export type ArtifactViewStatus = "ready" | "loading" | "failed" | "unavailable"

export interface ArtifactViewModel {
  artifactId: string
  taskId?: string
  sessionId?: string
  name?: string
  kind?: ArtifactKind
  mediaType?: string
  sizeBytes?: number
  revision?: number
  capabilities: ArtifactDescriptor["capabilities"]
  status: ArtifactViewStatus
  canPreview: boolean
  canDownload: boolean
  sensitive: boolean
  redacted: boolean
  summary?: string
}

const artifactKindSchema = z.enum(["document", "spreadsheet", "slides", "pdf", "image", "code", "html", "data", "evidence"])
const artifactStatusSchema = z.enum(["ready", "loading", "failed", "unavailable"])
const artifactDescriptorSchema = z.object({
  artifactId: z.string().min(1),
  name: z.string().min(1),
  mediaType: z.string().min(1),
  kind: artifactKindSchema,
  revision: z.number().int().min(1),
  capabilities: z.array(z.unknown()),
  security: z.record(z.string(), z.unknown()),
}).passthrough()

export function projectArtifact(input: ArtifactDescriptor, status: ArtifactViewStatus = "ready"): ArtifactViewModel {
  if (!artifactDescriptorSchema.safeParse(input).success || !artifactStatusSchema.safeParse(status).success) {
    const artifactId = input && typeof input === "object" && typeof (input as { artifactId?: unknown }).artifactId === "string"
      ? (input as { artifactId: string }).artifactId : "unknown"
    return { artifactId, capabilities: [], status: "unavailable", canPreview: false, canDownload: false, sensitive: false, redacted: false }
  }

  const sensitive = input.security.sensitive === true
  const redacted = input.security.redacted === true
  return {
    artifactId: input.artifactId,
    taskId: input.taskId,
    sessionId: input.sessionId,
    name: input.name,
    kind: input.kind,
    mediaType: input.mediaType,
    sizeBytes: input.sizeBytes,
    revision: input.revision,
    capabilities: [...input.capabilities],
    status,
    canPreview: input.capabilities.includes("preview") && !sensitive,
    canDownload: input.capabilities.includes("download") && !sensitive,
    sensitive,
    redacted,
    ...(sensitive ? {} : { summary: `${input.name} · revision ${input.revision}` }),
  }
}
