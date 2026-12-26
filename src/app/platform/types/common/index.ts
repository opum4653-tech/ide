/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

export interface TextContent {
  type: "text";
  text: string;
}

export interface ThoughtContent {
  type: "thought";
  text: string;
}

export interface DiffHunk {
  old: { start: number; lines: string[] };
  new: { start: number; lines: string[] };
  lines?: Array<{
    kind: "add" | "del" | "context";
    oldLine?: number;
    newLine?: number;
    text: string;
  }>;
}

export interface DiffContent {
  type: "diff";
  diff: {
    path: string;
    old: string;
    new: string;
    hunks?: DiffHunk[];
    patch?: string;
    added?: number;
    removed?: number;
    isNew?: boolean;
    firstChangedLine?: number;
  };
}

export interface CommandOutputContent {
  type: "command_output";
   
  command?: string;
   
  output: string;
  exitCode?: number | null;
}

export type ToolCallContent = TextContent | DiffContent | CommandOutputContent;

export type ToolCallStatus = "in_progress" | "completed" | "failed";

export type ToolKind =
  | "read_file"
  | "edit"
  | "grep"
  | "list_dir"
  | "run_terminal_command"
  | "web_search"
  | "web_fetch"
  | "todo_write"
  | "spawn_subagent"
  | "memory_search"
  | string;  

export interface AgentMessageChunk {
  type: "agent_message_chunk";
  content: TextContent[];
}

export interface UserMessageReplay {
  type: "user_message_replay";
  content: TextContent[];
}

export interface AgentThoughtChunk {
  type: "agent_thought_chunk";
  content: ThoughtContent[];
}

export interface ToolCallUpdate {
  type: "tool_call";
  toolCallId: string;
  title: string;
  kind: ToolKind;
  status: ToolCallStatus;
   
  rawInput?: unknown;
  content: ToolCallContent[];
}

export interface ToolCallDeltaUpdate {
  type: "tool_call_update";
  toolCallId: string;
   
  update: Record<string, unknown>;
}

export interface PlanUpdate {
  type: "plan";
  plan: Plan;
}

export interface Plan {
  entries: PlanEntry[];
}

export interface PlanEntry {
   
  content: string;
   
  priority: PlanEntryPriority;
   
  status: PlanEntryStatus;
}

export type PlanEntryPriority = "high" | "medium" | "low";
export type PlanEntryStatus = "pending" | "in_progress" | "completed";

export interface UsageUpdate {
  type: "usage_update";
  usage: {
    promptTokens?: number;
    completionTokens?: number;
    totalTokens?: number;
  };
}

export interface ExtensionSessionUpdate {
  type: string;
  [key: string]: unknown;
}

export interface TokenUsageCategory {
   
  label: string;
  tokens: number;
   
  detail?: string;
}

export interface ContextInfo {
  used: number;
   
  total: number;
  usagePct: number;
  systemPromptTokens: number;
  toolDefinitionsCount: number;
  toolDefinitionsTokens: number;
  messageCount: number;
  messageTokens: number;
  turnCount: number;
  toolCallCount: number;
  compactionCount: number;
  freeTokens: number;
  autoCompactThresholdPercent?: number;
  usageCategories?: TokenUsageCategory[];
}

export interface SessionInfoResponse {
  sessionId: string;
  cwd: string;
  model?: string | null;
  modelDisplayName?: string;
  context: ContextInfo;
}

export interface SessionUsage {
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
  cachedReadTokens: number;
  numTurns?: number;
  usageIsIncomplete?: boolean;
}

export type SessionUpdate =
  | AgentMessageChunk
  | AgentThoughtChunk
  | ToolCallUpdate
  | ToolCallDeltaUpdate
  | PlanUpdate
  | UsageUpdate
  | ExtensionSessionUpdate;

export type PermissionKind = "allow" | "allow_session" | "allow_always" | "deny";

export interface PermissionOption {
  optionId: string;
  kind: PermissionKind;
  title: string;
  id?: string;
}

export interface PermissionRequest {
   
  requestId: string;
  sessionId: string;
  toolCallId: string;
  toolKind: ToolKind;
  title: string;
   
  rawInput?: unknown;
  options: PermissionOption[];
}

export type StopReason =
  | "end_turn"
  | "max_turns"
  | "rate_limited"
  | "cancelled"
  | string;

export interface PromptComplete {
  sessionId: string;
  promptId: string;
  turnId?: number;
  stopReason: StopReason;
  cancelTrigger?: string;
  durationMs?: number;
  usage?: {
    promptTokens?: number;
    completionTokens?: number;
    totalTokens?: number;
  };
}

export type SessionStatus = "working" | "completed" | "failed" | "pending" | "planning";

export interface SessionSummary {
  sessionId: string;

  title: string;
   
  updatedAt?: string;
   
  cwd: string;
   
  isGitRepo?: boolean;

  pinned?: boolean;

  archived?: boolean;
   
  currentModelId?: string;
   
  expertId?: string;
   
  expertName?: string;
   
  expertAvatar?: string;
   
  status?: SessionStatus;
   
  parentSessionId?: string;
   
  origin?: "subagent";
  subagentMode?: "one-shot" | "continuable";
}

export interface SessionSummaryEvent {
  sessionId: string;
  title: string;
}

export interface SkillInfo {
  name: string;
  displayName?: string;
  description?: string;
   
  scope?: string;
  enabled: boolean;
  userInvocable?: boolean;
   
  path?: string;
}

export interface McpServerEntry {
  name: string;
   
  transport?: string;
   
  target?: string;
  enabled: boolean;
   
  source?: string;
  disabledReason?: string;
  vendor?: string;
  runtimeStatus?: "connecting" | "ready" | "disabled" | "failed" | string;
  toolCount?: number;
  emailProfile?: "generic" | "qq-agent-mail" | "gmail" | "outlook" | "imap-smtp" | "jmap" | string;
  runtimeError?: string;
}

export interface McpRuntimeStatus {
  serverName: string;
  status: "connecting" | "ready" | "disabled" | "failed" | string;
  toolCount: number;
  error?: string;
}

export interface McpUpsertRequest {
  name: string;
   
  transport: string;
   
  target: string;
  args?: string[];
  env?: Record<string, string>;
  headers?: Record<string, string>;
  enabled?: boolean;
}

export interface McpAuthTriggerResult {
   
  status: "authenticated" | "cancelled" | "failed" | "pending" | "setup_required";
  error?: string;
}

export interface McpAuthStatusEntry {
  serverName: string;
  status: string;
}

export interface ConnectorCliStatus {
  hasSpec: boolean;
   
  installed: boolean;
  cliVersion?: string;
   
  authed: boolean;
   
  qrModal: boolean;
  error?: string;
}

export interface ConnectorCliAuthResult {
  ok: boolean;
  authed: boolean;
  error?: string;
}

export interface ConnectorCliAuthUrlEvent {
  source: string;
  url: string;
  qrModal: boolean;
  suppressBrowser: boolean;
}

export interface ConnectorCliAuthLogEvent {
  source: string;
  line: string;
}

export interface ConnectorCliAuthDoneEvent {
  source: string;
  ok: boolean;
  authed: boolean;
  error?: string;
}

export interface AgentEntry {
  name: string;
  description?: string;
   
  scope: string;
   
  path: string;
   
  raw: string;
   
  avatar?: number;
   
  modelTags?: string[];
}

export interface PermissionRule {
  action: string;
  tool: string;
  pattern?: string;
}

export interface MemoryEntry {
   
  scope: string;
   
  path: string;
  content: string;
  size: number;
}

export interface SearchHit {
  sessionId: string;
  cwd?: string;
  title?: string;
  snippet?: string;
  rank?: number;
  updatedAt?: string;
}

export interface RewindPoint {
  promptIndex: number;
  promptPreview?: string;
  timestamp?: string;
   
  messagePreview?: string;
   
  hasFileChanges?: boolean;
   
  hasMemoryChanges?: boolean;
   
  toolNames?: string[];
}

export interface SlashCommand {
  name: string;
  description?: string;
  argumentHint?: string;
  source?: string;
   
  isAdapter?: boolean;
}

export interface RunningTask {
  id: string;
  kind?: string;
  description?: string;
  status?: string;
  sessionId?: string;
}

export * from "./tasks";

export interface SubagentLiveEvent {
   
  sessionId: string;
   
  phase: "spawned" | "progress" | "finished";
   
  subagentId: string;
  childSessionId?: string;
  description?: string;
  subagentType?: string;
   
  status?: string;
  durationMs?: number;
  turnCount?: number;
  toolCallCount?: number;
  tokensUsed?: number;
  contextWindowTokens?: number;
  contextUsagePct?: number;
  toolsUsed?: string[];
  error?: string;
  output?: string;
}

export interface TurnErrorEvent {
  sessionId: string;
   
  kind: "rate_limit" | "error";

  detail?: string;
}

export type ScheduleFreq = "DAILY" | "WEEKLY" | "MONTHLY" | "YEARLY" | "HOURLY";

export interface AutomationSchedule {
  freq: ScheduleFreq;
  interval: number;
   
  byday: string[];
   
  bymonthday: number[];
   
  bymonth: number[];
  byhour: number;
  byminute: number;
  intervalHours: number;
}

export type AutomationScheduleType = "recurring" | "once";
export type AutomationPermissionMode = "fullAccess" | "default";
export type AutomationStatus = "ACTIVE" | "PAUSED";

export interface InspirationCard {
  title: string;
  summary: string;
  takeaway: string;
}

export interface InspirationStarted {
  sessionId: string;
  category: string;
  count: number;
}

export type ThinkingLevelName = "off" | "minimal" | "low" | "medium" | "high" | "xhigh";
export type AutoModeStrategy = "balanced" | "cost" | "speed" | "quality";
export type PromptCachingMode = "auto" | "aggressive" | "off";

export interface AgentDefaults {
  defaultModel: string;
  exploreSubagentModel?: string;
  workerSubagentModel?: string;
  browserSubagentModel?: string;
  fastModel?: string;
  defaultThinkingLevel?: ThinkingLevelName;
  autoModeEnabled?: boolean;
  autoModeStrategy?: AutoModeStrategy;
  fallbackModels?: string[];
  promptCachingMode?: PromptCachingMode;
  dailyBudgetUsd?: number;
  monthlyBudgetUsd?: number;
  budgetAutoDowngrade?: boolean;
  defaultPermission: string;
  rememberToolApprovals?: boolean;
  outputStyle?: string;
}

export interface PluginEntry {
  name: string;
  id?: string;
  root?: string;
  scope?: string;
  trusted?: boolean;
  enabled: boolean;
  version?: string;
  description?: string;
  skillCount?: number;
  skillNames?: string[];
  agentCount?: number;
  agentNames?: string[];
  hookStatus?: string;
  hookCount?: number;
  hookPoints?: string[];
  hookDiagnostics?: Array<{ level: string; message: string; event?: string; matcher?: string }>;
  mcpServerCount?: number;
  mcpStatus?: string;
  marketplaceSource?: string;
  conflict?: unknown;
}

export interface PluginsListResponse {
  plugins: PluginEntry[];
}

export interface MarketplacePluginEntry {
  name: string;
  version?: string;
  description?: string;
  category?: string;
  author?: string;
  tags?: string[];
  homepage?: string;
  iconUrl?: string;
  relativePath: string;
  skillCount: number;
  hasHooks: boolean;
  hasAgents: boolean;
  hasMcp: boolean;
  installStatus: string;
  installedVersion?: string;
   
  remoteUrl?: string;
   
  remoteRef?: string;
}

export interface MarketplaceScanResult {
  sourceName: string;
  sourceKind: string;
  sourceUrlOrPath: string;
   
  sourceKindValue?: "local" | "remote";
   
  builtIn?: boolean;
  plugins: MarketplacePluginEntry[];
  error?: string;
   
  refreshedAt?: string;

  totalPackages?: number;

  totalPages?: number;
}

export interface MarketplaceListResponse {
  sources: MarketplaceScanResult[];
}

export interface MarketplaceActionResult {
  ok?: boolean;
   
  path?: string;
   
  version?: string;
   
  ninsorAgentPriorityEnabled?: boolean;
   
  ninsorAgentPriorityEnabledBefore?: boolean;
   
  capability?: string;
}

export type LibraryMediaKind = "image" | "video";

export type LibraryMediaSource = "upload" | "generated";

export interface LibraryMediaItem {
  id: string;
  kind: LibraryMediaKind;
  source: LibraryMediaSource;
  mediaType: string;
  name?: string;
  bytes: number;
  sha256: string;
  createdAt: string;
  sessionId?: string;
}

export interface Automation {
  id: string;
  name: string;
  prompt: string;
   
  cwds: string;
  status: AutomationStatus;
  modelId?: string;
  modelIsThinking?: boolean;
  skills: string[];
  expertId?: string;
  expertName?: string;
  connectorIds: string[];
  permissionMode: AutomationPermissionMode;
  scheduleType: AutomationScheduleType;
  schedule: AutomationSchedule;
   
  scheduledDate?: string;
   
  scheduledTime?: string;
   
  validFromDate?: string;
  validUntilDate?: string;
  pushToWeChat: boolean;
  lastRunAt?: string;
  nextRunAt?: string;
  createdAt: string;
  tenantId?: string;
  creatorSubject?: string;
}

export interface AutomationRunRecord {
  id: string;
  automationId: string;
  automationName: string;
  status: "running" | "success" | "failed" | string;
  startedAt: string;
  finishedAt?: string;
  sessionId?: string;
   
  summary?: string;
  archived: boolean;
  tenantId?: string;
  creatorSubject?: string;
}

export interface AutomationSnapshot {
  automations: Automation[];
  records: AutomationRunRecord[];
}

export interface ConnectorCategory {
  id: string;
  zh: string;
}

export interface ConnectorItem {
  id: string;
  name: string;
  nameEn?: string;
  desc: string;
  descEn?: string;
   
  source: string;
   
  kind: string;
   
  authMode?: string;
   
  examplesZh: string[];
   
  cat: string;
   
  iconLocal?: string;
   
  tokenSchema?: TokenSchema;
}

export interface TokenField {
   
  key: string;
  label?: string;
   
  type?: string;
  required?: boolean;
  placeholder?: string;
  description?: string;
}

export interface TokenSchema {
  title?: string;
  description?: string;
  docUrl?: string;
  docLabel?: string;
  fields: TokenField[];
}

export interface ConnectorCatalog {
  root: string;
  categories: ConnectorCategory[];
  connectors: ConnectorItem[];
}

export interface SkillCategory {
  id: string;
  zh: string;
}

export interface SkillItem {
   
  id: string;
  name: string;
  desc: string;
  descEn?: string;
  version?: string;
  whenToUse?: string;
   
  sourceDir: string;
   
  origin: "connector" | "builtin";
   
  plugin?: string;
   
  iconLocal?: string;
   
  cat: string;
   
  featured?: boolean;
}

export interface SkillCatalog {
  root: string;
  builtinRoot: string;
  categories: SkillCategory[];
  skills: SkillItem[];
}

export interface SkillCatalogItem {
  id: string;
  name: string;
  desc: string;
   
  seg: "recommend" | "skillhub" | "plugin";
   
  cat: string;
   
  featured?: boolean;
   
  reason?: string;
   
  color?: string;
}

export interface ConnectorCatalogItem {
  id: string;
  name: string;
  desc: string;
   
  color?: string;
}

export interface McpConfigFile {
  filePath: string;
  content: string;
}

export interface ExpertCategory {
  id: string;
  zh: string;
  en: string;
}

export interface ExpertItem {
  id: string;
  cat: string;
  name: string;
  nameEn?: string;
   
  title: string;
  titleEn?: string;
  desc: string;
  tags: string[];
   
  type: "agent" | "team" | string;
  author?: string;
   
  ribbon?: string;
   
  init?: string;
  opc?: boolean;
   
  pos?: number;
  updated?: string;
   
  avatarLocal?: string;
   
  avatarUrl?: string;
   
  plugin?: string;
   
  agentName?: string;
   
  quickPrompts?: string[];

  ninsorAgentDevSlug?: string;
}

export interface ExpertCatalog {
  root: string;
  categories: ExpertCategory[];
  experts: ExpertItem[];
   
  featuredScenes: CatalogFeaturedScene[];
}

export interface WorkBuddyImportPreview {
  version: 1;
  previewToken: string;
  sourceRoot: string;
  pluginId: string;
  versionName: string;
  disposition: "new" | "same" | "upgrade" | "downgrade" | "conflict" | "blocked";
  team: boolean;
  leadAgent?: string;
  members: Array<{ agentId: string; role?: string; lead: boolean }>;
  skills: string[];
  files: Array<{ path: string; kind: "agent" | "skill" | "avatar" | "manifest"; bytes: number; sha256: string }>;
  warnings: string[];
  errors: string[];
  createdAt: number;
}

export interface WorkBuddyImportResult {
  version: 1;
  importId: string;
  pluginId: string;
  status: "installed" | "already-installed" | "rolled-back";
  installedFiles: string[];
  expertRoot: string;
  autoActivated: false;
}

export interface WorkBuddyImportStatus {
  version: 1;
  importId: string;
  pluginId: string;
  status: "installed" | "rolled-back";
  files: string[];
  backupPath?: string;
  createdAt: number;
}

export interface CatalogFeaturedScene {
  id: string;
  zh: string;
  expertIds: string[];
   
  imageLocal?: string;
   
  imageUrl?: string;
}

export interface FeaturedScene {
  id: string;
  zh: string;
  expertIds: string[];
   
  imageLocal?: string;
   
  image?: string;
   
  from?: string;
  to?: string;
}

export type ProviderId =
  | "openai" | "anthropic" | "google" | "deepseek" | "groq"
  | "mistral" | "xai" | "newapi" | "echo" | (string & {});

export interface NinsorAgentPackageCatalogEntry {
   
  readonly packageNames: readonly string[];
   
  readonly capability: string;
   
  readonly owner: string;
   
  readonly passthrough: boolean;
   
  readonly ninsorAgentPackageHint?: string;
   
  readonly capabilityLabel: string;
}

export const PI_PACKAGE_CATALOG: readonly NinsorAgentPackageCatalogEntry[] = [
  { packageNames: ["pi-mcp-adapter"], capability: "mcp", owner: "app-mcp-client", passthrough: true, ninsorAgentPackageHint: "pi-mcp-adapter", capabilityLabel: "MCP Client" },
  { packageNames: ["pi-permission-system"], capability: "permission", owner: "app-authorization", passthrough: true, ninsorAgentPackageHint: "pi-permission-system", capabilityLabel: "Permission System" },
  { packageNames: ["pi-goal", "pi-goal-x", "@narumitw/pi-goal"], capability: "goal", owner: "app-team", passthrough: true, ninsorAgentPackageHint: "pi-goal", capabilityLabel: "Goals / Teams" },
  { packageNames: ["pi-plan-mode", "@narumitw/pi-plan-mode", "@arvoretech/pi-plan-mode", "@plannotator/pi-extension"], capability: "plan", owner: "pi-plan-mode", passthrough: true, ninsorAgentPackageHint: "pi-plan-mode", capabilityLabel: "Plan Mode" },
  { packageNames: ["pi-todo", "pi-tasks", "pi-tasklist", "@narumitw/pi-todo", "@anthropic/pi-todo"], capability: "task", owner: "app-task", passthrough: true, ninsorAgentPackageHint: "@juicesharp/rpiv-todo", capabilityLabel: "Task List" },
  { packageNames: ["pi-session", "pi-sessions", "pi-history", "pi-bookmark", "pi-session-manager", "@anthropic/pi-session"], capability: "session", owner: "app-session", passthrough: true, ninsorAgentPackageHint: "pi-session", capabilityLabel: "Session Management" },
  { packageNames: ["pi-fs", "pi-filesystem", "pi-fs-tools", "pi-file-tools", "pi-filetree", "@anthropic/pi-fs"], capability: "fs", owner: "app-fs-local", passthrough: true, ninsorAgentPackageHint: "pi-fs", capabilityLabel: "File System" },
  { packageNames: ["pi-lens"], capability: "lens", owner: "pi-lens", passthrough: true, ninsorAgentPackageHint: "pi-lens", capabilityLabel: "Code Lens" },
  { packageNames: ["pi-simplify"], capability: "simplify", owner: "pi-simplify", passthrough: true, ninsorAgentPackageHint: "pi-simplify", capabilityLabel: "Code Simplification" },
  { packageNames: ["pi-hashline-edit-pro", "pi-hashline-edit"], capability: "hashline", owner: "pi-hashline-edit-pro", passthrough: true, ninsorAgentPackageHint: "pi-hashline-edit-pro", capabilityLabel: "Hashline Edit" },
  { packageNames: ["@dietrichgebert/ponytail", "ponytail"], capability: "worktree", owner: "@dietrichgebert/ponytail", passthrough: true, ninsorAgentPackageHint: "@dietrichgebert/ponytail", capabilityLabel: "Worktree Workspace" },
  { packageNames: ["pi-goal-list-loop-audit"], capability: "automation", owner: "pi-goal-list-loop-audit", passthrough: true, ninsorAgentPackageHint: "pi-goal-list-loop-audit", capabilityLabel: "Automation Queue Audit" },
];

export function findNinsorPackageCatalogEntry(packageName: string): NinsorAgentPackageCatalogEntry | undefined {
  if (!packageName) return undefined;
  return PI_PACKAGE_CATALOG.find((entry) => entry.packageNames.includes(packageName));
}
 
