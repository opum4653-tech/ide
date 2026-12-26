/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

export {
  StorageGateway,
  createStorageEvent,
  type IdempotentResult,
  type StorageCommand,
  type StorageDriver,
  type StorageEventEnvelope,
  type StorageGatewayOptions,
  type StorageReadMode,
  type StorageTransaction,
  type MigrationResult,
} from "./driver/contract";
export {
  agentHome,
  agentPath,
  aiTrackingDir,
  commandsDir,
  dataRoot,
  defaultAgentWorkspace,
  encodeProjectSlug,
  extensionsDir,
  isNinsorAgentDirPinnedByUs,
  isProtectedDataPath,
  pinNinsorAgentDirEnv,
  brainDir,
  plansDir,
  pluginsDir,
  projectDir,
  projectsDir,
  resetNinsorAgentDirPinForTests,
  rulesDir,
  sandboxDir,
  skillsDir,
  subagentsDir,
  userAgentsHome,
  vaultDir,
} from "./paths";
export { ensureDataLayoutSync } from "./layoutMigration";
export { syncDefaultSkillsSync } from "./defaultSkills";
export {
  AiTrackingStore,
  getAiTrackingStore,
  resetAiTrackingStoreForTests,
  type AiCodeHashInput,
  type AiCodeSource,
  type ConversationSummaryInput,
  type ScoredCommitInput,
  type VerificationRunInput,
} from "./sqlite/aiTrackingStore";
export { hashRedactedValue, redactStorageValue } from "./driver/redact";
export { SqliteDriver, type JournalMode, type SqliteDriverOptions, type StorageHealthSnapshot } from "./sqlite/driver";
export { closeStorage, openStorage, openStorageSync, type OpenStorageOptions, type OpenStorageResult, type OpenStorageSyncResult } from "./sqlite/openStorage";
export { restoreStorageBackup, type RestoreStorageBackupOptions, type RestoreStorageBackupResult } from "./sqlite/restore";
export { applyPendingStorageRestore, applyPendingStorageRestoreSync, createStorageBackup, stageStorageRestore, type ApplyPendingRestoreResult, type StageStorageRestoreOptions, type StageStorageRestoreResult } from "./sqlite/pendingRestore";
export { DurableOperationStore, WriterLeaseStore, type DurableOperation, type DurableOperationStatus, type WriterLease } from "./sqlite/coordination";
export { MigrationIssueStore, type MigrationIssue, type MigrationIssueInput } from "./sqlite/migrationIssues";
export { HarnessCursorStore } from "./sqlite/harnessState";
export { CollaborationContractStore, CollaborationInboxCursorStore, type CollaborationTaskContract, type CollaborationInboxCursor } from "./sqlite/collaborationState";
export { EventStore, type EventConsumerCursor, type EventProjector, type EventReplayOptions, type EventReplaySummary, type StoredEventRow } from "./sqlite/events";
export { SyncEventCollection, type SyncEventCollectionOptions } from "./sqlite/syncEventCollection";
export { TeamCatalog, type TeamCatalogMember, type TeamCatalogRecord } from "./sqlite/teamCatalog";
export { DEFAULT_MIGRATIONS, DowngradeBlockedError, MigrationRunner, type MigrationStep } from "./sqlite/migration";
export { SessionCatalog, type SessionCatalogRecord, type SessionCatalogQuery } from "./sqlite/sessionCatalog";
export { SettingsRegistry, type StoredSetting } from "./sqlite/settings";
export {
  SettingsStore,
  type SettingsValidator,
  type SettingsNamespaceStats,
  type SettingsStoreOptions,
} from "./sqlite/settingsStore";
export { SettingsDocumentStore, type SettingsDocument } from "./sqlite/settingsDocument";
export { TaskCatalog, type TaskCatalogEntry, type TaskCatalogOptions } from "./sqlite/taskCatalog";

export { ApprovalCatalog, type ApprovalCatalogOptions, type ApprovalCatalogRecord } from "./sqlite/approvalCatalog";
export { McpRegistry, type McpRegistryRecord } from "./sqlite/mcpRegistry";
export { MemoryIndex, type MemoryDocument } from "./sqlite/memory";
export {
  CanvasCatalog,
  type CanvasCatalogOptions,
  type CanvasDocument,
  type CanvasDocumentInput,
  type CanvasKind,
  type CanvasRevision,
} from "./sqlite/canvasCatalog";
export { EmailStateStore, type EmailStateDocument, type EmailStateStoreOptions } from "./sqlite/emailState";
export { WorkspaceCatalog, type WorkspaceCatalogDocument, type WorkspaceCatalogOptions, type WorkspaceCatalogRecord } from "./sqlite/workspaceCatalog";
export { CalendarCatalog, type CalendarCatalogEvent, type CalendarCatalogOptions, type CalendarCatalogQuery, type CalendarEventStatus } from "./sqlite/calendarCatalog";
 
export { NinsorAgentSessionCatalogAdapter, type NinsorAgentSessionImportResult, type NinsorAgentSessionCatalogOptions } from "./adapters/ninsorAgentSessionCatalog";
export { LegacyFilesAdapter, type LegacyImportReport, type LegacyTeamMember, type LegacyTeamRecord } from "./adapters/legacyFiles";
export { LegacySourcePreflight, preflightLegacySource, preflightLegacySources, type LegacyPreflightRecord, type LegacyPreflightReport, type LegacyPreflightSecretRisk, type LegacyPreflightSource, type LegacySourceKind } from "./adapters/legacyPreflight";
export { ContentAddressedObjectStore, type StoredObject } from "./files/objectStore";
export { createPlatformSecretStore, EphemeralSecretStore, PlatformKeychainSecretStore, UnsupportedSecretStore, type KeychainSecretStoreOptions, type PlatformSecretStoreOptions, type SecretRef, type SecretStore } from "./secrets/secretStore";
export { CredentialStore, type CredentialDocument, type CredentialRecord, type CredentialStoreOptions } from "./secrets/credentialStore";
export { McpAuthStore, type McpAuthCredential, type McpAuthState, type McpAuthStatus, type McpAuthStoreOptions } from "./sqlite/mcpAuth";
export { StorageMetricsRegistry, type StorageMetrics, type StorageMetricsSnapshot } from "./observability/metrics";
export { storageMetricsRegistry } from "./sqlite/driver";
export { CollaborationBootstrapStore, summarizeContract, summarizeCursor, summarizeEvent, type CollaborationBootstrapOptions, type CollaborationBootstrapSnapshot, type CollaborationBootstrapContract, type CollaborationBootstrapCursor, type CollaborationBootstrapEvent } from "../browser/collaborationBootstrap";

export { TaskBootstrapStore, redactTaskSnapshot, type TaskBootstrapSnapshot } from "../browser/taskAutomationBootstrap";
export { WorkspaceBootstrapStore, summarizeWorkspaceCatalog, type WorkspaceBootstrapSnapshot, type WorkspaceBootstrapSummary } from "../browser/workspaceBootstrap";
export { RendererStorageGateway, RendererStorageVersionConflictError, type RendererStorageValue } from "../browser/storageGateway";
export { errorCode, isMissingSource, legacySourceError } from "./adapters/legacyErrors";
export { BRAIN_MIGRATIONS } from "./sqlite/brainMigrations";
export {
  applyStatePatch,
  diffState,
  patchState,
  type StatePatchOp,
} from "./sqlite/brainStatePatch";
export {
  isWorkflowCheckpointDue,
  WORKFLOW_STATE_CHECKPOINT_PATCHES,
  WorkflowJournalStore,
  WorkflowRunFenceError,
  type BrainWorkflowEntryInput,
  type BrainWorkflowRunHeader,
  type BrainWorkflowRunStatus,
  type StoredBrainWorkflowRun,
} from "./sqlite/workflowJournalStore";
export {
  ObservationalMemoryStore,
  type BufferedObservationChunk,
  type ObservationalMemoryFlags,
  type ObservationalMemoryRecord,
} from "./sqlite/observationalMemoryStore";
export {
  ThreadStateRevisionError,
  ThreadStateStore,
  type ThreadBranchRecord,
  type ThreadStateEntry,
} from "./sqlite/threadStateStore";
export {
  SignalQueueStore,
  type BrainSignalCategory,
  type BrainSignalStatus,
  type StoredBrainSignal,
} from "./sqlite/signalQueueStore";
export {
  BrainOpsStore,
  type BrainBackgroundTaskRecord,
  type BrainBackgroundTaskStatus,
  type BrainScoreRecord,
} from "./sqlite/brainOpsStore";
export {
  CodebaseIndexStore,
  cosineSimilarity,
  type ArchitectureGraphEdge,
  type ArchitectureGraphNode,
  type ArchitectureGraphSlice,
  type ChunkEmbeddingStatus,
  type CodebaseChunkHit,
  type CodebaseChunkInput,
  type CodebaseEdgeInput,
  type CodebaseEdgeKind,
  type CodebaseFileIndexBatchItem,
  type CodebaseFileRecord,
  type CodebaseFileStat,
  type CodebaseSymbolHit,
  type CodebaseSymbolInput,
  type EmbeddingCompatibilityProfile,
  type RankedRepoMapFileSummary,
  type RankedRepoMapResult,
  type RankedRepoMapSymbolSummary,
  type SemanticQueryCoverage,
} from "./sqlite/codebaseStore";
export {
  CodebaseDiscoveryStore,
  type DiscoveryDirRecord,
  type DiscoveryDirState,
  type DiscoveryRunRecord,
  type DiscoveryRunStatus,
  type DualCoverageSummary,
  type FileDiscoveryState,
  type FileSearchState,
  type FileSemanticState,
  type FileStateInput,
  type FileStateRecord,
} from "./sqlite/discoveryStore";
export {
  KnowledgeGraphStore,
  extractWikilinkRefs,
  type KnowledgeEdgeRecord,
  type KnowledgeNodeRecord,
  type KnowledgeOrigin,
  type MemoryVectorRecord,
} from "./sqlite/knowledgeGraphStore";
export {
  RewindBlobStore,
  computeContentSha256,
  type RewindDecisionRow,
  type RewindTurnEntryRecord,
} from "./sqlite/rewindBlobStore";
