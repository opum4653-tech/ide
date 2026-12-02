/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useCallback, useEffect, useId, useState } from "react";
import { localize } from "@ninide/nls";
import { Skeleton } from "@ninide/ui-primitives";
import {
  AssistantIcon,
  AddCircleIcon,
  SearchIcon,
  SparklesIcon,
  Code2Icon,
  FileTextIcon,
  GlobeIcon,
  BriefcaseIcon,
  ChevronRightIcon,
  DeleteIcon,
  EditToolIcon,
  XCloseIcon,
  ChatBubbleIcon,
  ChevronLeftIcon,
  MoreDotsIcon,
} from "@ninide/ui-primitives/icons";
import {
  agentsDelete,
  agentsList,
  agentsSave,
  agentsTemplate,
} from "@ninide/ui-contract/pi-client";
import type { AgentEntry } from "@ninide/shared-types";
import { confirm } from "@ninide/platform/electron-api";

const AVATAR_PRESETS: { bg: string }[] = [
  { bg: "#FF6B9D" },
  { bg: "#4FC3F7" },
  { bg: "#81C784" },
  { bg: "#BA68C8" },
  { bg: "#FFB74D" },
  { bg: "#4DB6AC" },
  { bg: "#FF8A80" },
  { bg: "#5C6BC0" },
  { bg: "#D4E157" },
  { bg: "#AED581" },
  { bg: "#F06292" },
  { bg: "#7986CB" },
  { bg: "#A1887F" },
  { bg: "#90A4AE" },
  { bg: "#AED581" },
  { bg: "#FFD54F" },
  { bg: "#4DD0E1" },
  { bg: "#BA68C8" },
  { bg: "#FF8A65" },
  { bg: "#81D4FA" },
];

const MODEL_TAGS: { key: string; label: string; desc: string }[] = [
  { key: "default", label: "Default", desc: "General dialogue model, balanced speed and quality" },
  { key: "multimodal", label: "Multimodal", desc: "Supports images, files, and documents" },
  { key: "reasoning", label: "Reasoning", desc: "Deep reasoning, suitable for complex tasks" },
];

const ASSISTANT_TEMPLATES = [
  {
    id: "code-expert",
    name: "Code Specialist",
    description: "Specialized in software development, architecture, and debugging",
    icon: Code2Icon,
    color: "#00C29A",
    systemPrompt: "You are a code specialist focused on writing, debugging, and optimizing code. Provide concise, accurate, runnable solutions and explain key design decisions.",
    defaultAvatar: 3,
    defaultTags: ["default", "reasoning"],
    category: "Development",
  },
  {
    id: "doc-writer",
    name: "Doc Assistant",
    description: "Assists with technical documentation and reports",
    icon: FileTextIcon,
    color: "#1470B4",
    systemPrompt: "You are a technical documentation writer skilled at producing clear, structured guides, explanations, tutorials, and API references tailored to user needs.",
    defaultAvatar: 2,
    defaultTags: ["default"],
    category: "Documentation",
  },
  {
    id: "web-researcher",
    name: "Web Researcher",
    description: "Searches, synthesizes, and validates web research",
    icon: GlobeIcon,
    color: "#FF7800",
    systemPrompt: "You are a web researcher skilled at gathering, cross-verifying information from multiple sources, and delivering structured summaries with citations.",
    defaultAvatar: 17,
    defaultTags: ["default", "multimodal"],
    category: "Research",
  },
  {
    id: "business-analyst",
    name: "Business Analyst",
    description: "Analyzes business metrics and delivers insights",
    icon: BriefcaseIcon,
    color: "#9B59B6",
    systemPrompt: "You are a business analyst skilled at translating data into actionable insights. Focus on key metrics, trends, and risks with clear recommendations.",
    defaultAvatar: 8,
    defaultTags: ["reasoning"],
    category: "Analysis",
  },
];

type StatusVariant = "working" | "idle" | "abnormal";

interface AssistantsPanelProps {
  onUseAssistant?: (agent: AgentEntry) => void;
  onToast?: (message: string) => void;
  onPlaceholder?: (label: string) => void;
}

export function AssistantsPanel({ onUseAssistant, onToast }: AssistantsPanelProps) {
  const [searchQuery, setSearchQuery] = useState("");
  const [userAssistants, setUserAssistants] = useState<AgentEntry[]>([]);
  const [loading, setLoading] = useState(false);
  const [editing, setEditing] = useState<EditorDraft | null>(null);
  const [profileAgent, setProfileAgent] = useState<AgentEntry | null>(null);
  const [menuOpen, setMenuOpen] = useState<string | null>(null);

  const reload = useCallback(async () => {
    setLoading(true);
    try {
      setUserAssistants(await agentsList());
    } catch (e) {
      onToast?.(`Failed to load assistants: ${String(e).replace(/^Error:\s*/, "")}`);
    } finally {
      setLoading(false);
    }
  }, [onToast]);

  useEffect(() => { reload(); }, [reload]);

  const openFromTemplate = useCallback((tpl: (typeof ASSISTANT_TEMPLATES)[number]) => {
    setEditing({
      id: "", path: "", name: tpl.name, description: tpl.description,
      systemPrompt: tpl.systemPrompt, avatar: tpl.defaultAvatar,
      modelTags: [...tpl.defaultTags], isNew: true,
    });
  }, []);

  const openFromHireExpert = useCallback((expert: AgentEntry) => {
    setEditing({
      id: "", path: "", name: localize("settings.assistants.copyName", "{0} (Copy)", expert.name),
      description: expert.description ?? "",
      systemPrompt: extractBody(expert.raw),
      avatar: expert.avatar ?? Math.floor((hashStr(expert.name) % 20) + 1),
      modelTags: expert.modelTags ? [...expert.modelTags] : ["default"],
      isNew: true,
    });
  }, []);

  const openEdit = useCallback((a: AgentEntry) => {
    setEditing({
      id: a.name, path: a.path, name: a.name,
      description: a.description ?? "",
      systemPrompt: extractBody(a.raw),
      avatar: a.avatar, modelTags: a.modelTags ? [...a.modelTags] : [],
      isNew: false,
    });
  }, []);

  const handleSave = useCallback(async (draft: EditorDraft) => {
    if (!draft.name.trim()) { onToast?.("Name cannot be empty"); return; }
    try {
      const raw = await agentsTemplate(draft.name, draft.description, draft.systemPrompt, draft.avatar, draft.modelTags.length > 0 ? draft.modelTags : undefined);
      const saved = await agentsSave(draft.name, raw);
      onToast?.(draft.isNew ? `Created assistant "${saved.name}"` : "Saved");
      setEditing(null);
      reload();
    } catch (e) {
      onToast?.(`Save failed: ${String(e).replace(/^Error:\s*/, "")}`);
    }
  }, [onToast, reload]);

  const handleDelete = useCallback(async (agent: AgentEntry) => {
    if (!await confirm(`Delete assistant "${agent.name}"?`, { tone: "danger" })) return;
    try {
      await agentsDelete(agent.path);
      onToast?.("Deleted");
      reload();
    } catch (e) {
      onToast?.(`Delete failed: ${String(e).replace(/^Error:\s*/, "")}`);
    }
  }, [onToast, reload]);

  const filteredTemplates = ASSISTANT_TEMPLATES.filter((t) =>
    t.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
    t.description.toLowerCase().includes(searchQuery.toLowerCase()));
  const filteredAssistants = userAssistants.filter((a) =>
    a.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
    (a.description ?? "").toLowerCase().includes(searchQuery.toLowerCase()));

  const getStatusVariant = useCallback((_agent: AgentEntry): StatusVariant => "idle", []);

  if (profileAgent) {
    return (
      <ColleagueProfile
        agent={profileAgent}
        onBack={() => setProfileAgent(null)}
        onChat={() => { onUseAssistant?.(profileAgent); setProfileAgent(null); }}
        onEdit={() => { openEdit(profileAgent); setProfileAgent(null); }}
        onDelete={() => { handleDelete(profileAgent); setProfileAgent(null); }}
      />
    );
  }

  return (
    <div className="colleagues-panel-shell">
      <div className="colleagues-panel colleagues-panel--dashboard">
        {null}
        <div className="colleagues-panel-section">
          <div className="colleagues-panel-section-header colleagues-panel-section-header--dashboard">
            <h2 className="colleagues-panel-section-title">Assistants</h2>
            <div className="colleagues-panel-section-actions">
              <div className="colleagues-panel-search-wrap">
                <SearchIcon size="sm" className="colleagues-panel-search-icon" />
                <input
                  type="text"
                  className="colleagues-panel-search-input"
                  placeholder="Search assistants..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                />
              </div>
              <button
                className="colleagues-panel-create-btn"
                onClick={() => setEditing({
                  id: "", path: "", name: "", description: "",
                  systemPrompt: "", avatar: 1, modelTags: ["default"], isNew: true,
                })}
              >
                <AddCircleIcon size="sm" />
                <span>Create Assistant</span>
              </button>
            </div>
          </div>

          {null}
          {loading && filteredAssistants.length === 0 && (
            <div className="colleagues-panel-state" aria-busy="true">
              <Skeleton width={120} height={13} borderRadius={4} />
            </div>
          )}
          {!loading && filteredAssistants.length === 0 && userAssistants.length === 0 && (
            <div className="colleagues-panel-state colleagues-panel-state--empty">
              <AssistantIcon size="xl" className="colleagues-panel-empty-icon" />
              <p>No assistants yet. Create one from the templates below.</p>
            </div>
          )}

          {filteredAssistants.length > 0 && (
            <div className="colleague-card-grid">
              {filteredAssistants.map((agent) => {
                const statusVariant = getStatusVariant(agent);
                const isOpen = menuOpen === agent.path;
                return (
                  <div key={agent.path} className="colleague-card-wrapper">
                    <div
                      className={`colleague-card${isOpen ? " is-menu-open" : ""}`}

                      role="button"
                      tabIndex={0}
                      aria-label={localize("settings.assistants.viewProfileAria", "View profile for {0}", agent.name)}
                      onKeyDown={(e) => {
                         
                        if (e.target !== e.currentTarget) return;
                        if (e.key !== "Enter" && e.key !== " ") return;
                        e.preventDefault();
                        setProfileAgent(agent);
                      }}
                      onClick={(e) => {
                        if ((e.target as HTMLElement).closest(".colleague-card-more, .colleague-card-menu")) return;
                        setProfileAgent(agent);
                      }}
                    >
                      {null}
                      <button
                        className="colleague-card-more"
                        onClick={(e) => { e.stopPropagation(); setMenuOpen(isOpen ? null : agent.path); }}
                      >
                        <MoreDotsIcon size="sm" />
                      </button>
                      {null}
                      {isOpen && (
                        <div className="colleague-card-menu">
                          <button className="colleague-card-menu-item" onClick={() => { openEdit(agent); setMenuOpen(null); }}>
                            <EditToolIcon size="sm" /><span>Edit</span>
                          </button>
                          <div className="colleague-card-menu-separator" />
                          <button className="colleague-card-menu-item colleague-card-menu-item--danger" onClick={() => { handleDelete(agent); setMenuOpen(null); }}>
                            <DeleteIcon size="sm" /><span>Delete</span>
                          </button>
                        </div>
                      )}

                      {null}
                      <div className="colleague-card-identity">
                        <ColleagueAvatar index={agent.avatar} name={agent.name} size={48} status={statusVariant} />
                        <div className="colleague-card-identity-text">
                          <div className="colleague-card-name-row">
                            <span className="colleague-card-name">{agent.name}</span>
                            <span className={`colleague-card-status-pill colleague-card-status-pill--${statusVariant}`}>
                              {statusVariant === "working" ? "Busy" : statusVariant === "idle" ? "Idle" : "Error"}
                            </span>
                          </div>
                          <div className="colleague-card-role">
                            {agent.modelTags?.map((t) => MODEL_TAGS.find(m => m.key === t)?.label ?? t).join(" · ") || "General Assistant"}
                          </div>
                        </div>
                      </div>

                      {null}
                      <div className="colleague-card-description">
                        {agent.description ?? "(No description)"}
                      </div>

                      {null}
                      <button
                        className="colleague-card-chat-button"
                        onClick={(e) => { e.stopPropagation(); onUseAssistant?.(agent); }}
                      >
                        <ChatBubbleIcon size="sm" />
                        <span>Chat</span>
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {null}
        <div className="colleagues-panel-section">
          <div className="colleagues-panel-section-header">
            <h3 className="colleagues-panel-section-subtitle">
              <SparklesIcon size="sm" />
              <span>Recommended Templates</span>
            </h3>
          </div>
          <div className="colleague-card-grid">
            {filteredTemplates.map((tpl) => {
              return (
                <div key={tpl.id} className="colleague-card-wrapper">
                  {null}
                  <button
                    type="button"
                    className="colleague-card colleague-card--template"
                    style={{ textAlign: "left" }}
                    onClick={() => openFromTemplate(tpl)}
                  >
                    <div className="colleague-card-identity">
                      <ColleagueAvatar index={tpl.defaultAvatar} name={tpl.name} size={48} overrideColor={tpl.color} />
                      <div className="colleague-card-identity-text">
                        <div className="colleague-card-name-row">
                          <span className="colleague-card-name">{tpl.name}</span>
                        </div>
                        <div className="colleague-card-role">{tpl.category}</div>
                      </div>
                    </div>
                    <div className="colleague-card-description">{tpl.description}</div>
                    <div className="colleague-card-template-tags">
                      {tpl.defaultTags.map(t => (
                        <span key={t} className={`colleague-tag colleague-tag--${t}`}>
                          {MODEL_TAGS.find(m => m.key === t)?.label ?? t}
                        </span>
                      ))}
                    </div>
                  </button>
                </div>
              );
            })}
          </div>
        </div>

        {null}
        {userAssistants.length > 0 && (
          <div className="colleagues-panel-section">
            <div className="colleagues-panel-section-header">
              <h3 className="colleagues-panel-section-subtitle">
                <AssistantIcon size="sm" />
                <span>{localize("settings.assistants.createFromExisting", "Create from Existing Expert")}</span>
              </h3>
            </div>
            <p className="colleagues-panel-hire-hint">
              {localize("settings.assistants.createFromExistingHint", "Pick an existing expert as a template, then rename or customize its avatar as a new assistant.")}
            </p>
            <div className="colleagues-panel-hire-list">
              {userAssistants.slice(0, 8).map((expert) => (
                <button
                  key={expert.path}
                  className="colleagues-panel-hire-item"
                  onClick={() => openFromHireExpert(expert)}
                  title={localize("settings.assistants.createBasedOn", "Create new assistant based on \"{0}\"", expert.name)}
                >
                  <ColleagueAvatar index={expert.avatar} name={expert.name} size={32} />
                  <span>{expert.name}</span>
                  <ChevronRightIcon size="sm" />
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

      {editing && (
        <CreateColleagueDialog
          draft={editing}
          existingAgents={userAssistants}
          onCancel={() => setEditing(null)}
          onSave={handleSave}
          onHireExpert={openFromHireExpert}
        />
      )}
    </div>
  );
}

function ColleagueProfile({
  agent, onBack, onChat, onEdit, onDelete,
}: {
  agent: AgentEntry;
  onBack: () => void;
  onChat: () => void;
  onEdit: () => void;
  onDelete: () => void;
}) {
  return (
    <div className="colleague-profile">
      <div className="colleague-profile-header">
        <button className="colleague-profile-back" onClick={onBack}>
          <ChevronLeftIcon size="md" />
          <span>{localize("settings.assistants.back", "Back")}</span>
        </button>
      </div>
      <div className="colleague-profile-hero">
        <ColleagueAvatar index={agent.avatar} name={agent.name} size={72} />
        <div className="colleague-profile-info">
          <h2 className="colleague-profile-name">{agent.name}</h2>
          <p className="colleague-profile-role">
            {agent.modelTags?.map((t) => MODEL_TAGS.find(m => m.key === t)?.label ?? t).join(" · ") || "General Assistant"}
          </p>
          <p className="colleague-profile-desc">{agent.description ?? "(No description)"}</p>
          <div className="colleague-profile-meta">
            <span className="colleague-profile-scope">
              {agent.scope === "user" ? localize("settings.assistants.userScope", "User scope") : localize("settings.assistants.projectScope", "Project scope")}
            </span>
          </div>
        </div>
      </div>
      <div className="colleague-profile-prompt-section">
        <h3>System Prompt</h3>
        <pre className="colleague-profile-prompt">{extractBody(agent.raw) || localize("settings.assistants.noSystemPrompt", "(No system prompt)")}</pre>
      </div>
      <div className="colleague-profile-actions">
        <button className="btn btn--primary colleague-profile-btn" onClick={onChat}>
          <ChatBubbleIcon size="sm" />
          <span>{localize("settings.assistants.startChat", "Start Chat")}</span>
        </button>
        <button className="btn btn--ghost colleague-profile-btn" onClick={onEdit}>
          <EditToolIcon size="sm" />
          <span>Edit</span>
        </button>
        <button className="btn btn--ghost colleague-profile-btn colleague-profile-btn--danger" onClick={onDelete}>
          <DeleteIcon size="sm" />
          <span>Delete</span>
        </button>
      </div>
    </div>
  );
}

interface EditorDraft {
  id: string;
  path: string;
  name: string;
  description: string;
  systemPrompt: string;
  avatar?: number;
  modelTags: string[];
  isNew: boolean;
}

function CreateColleagueDialog({
  draft, existingAgents, onCancel, onSave, onHireExpert,
}: {
  draft: EditorDraft;
  existingAgents: AgentEntry[];
  onCancel: () => void;
  onSave: (draft: EditorDraft) => void;
  onHireExpert: (agent: AgentEntry) => void;
}) {
  const [d, setD] = useState<EditorDraft>(draft);
  const [tab, setTab] = useState<"create" | "hire">(draft.isNew && !draft.name ? "create" : "create");
  const fieldId = useId();
  const set = <K extends keyof EditorDraft>(k: K, v: EditorDraft[K]) =>
    setD((prev) => ({ ...prev, [k]: v }));

  const toggleTag = (key: string) => {
    setD((prev) => ({
      ...prev,
      modelTags: prev.modelTags.includes(key)
        ? prev.modelTags.filter((t) => t !== key)
        : [...prev.modelTags, key],
    }));
  };

  { 

}
  return (
    <div
      className="modal-overlay create-colleague-overlay"
      role="presentation"
      onClick={(e) => { if (e.target === e.currentTarget) onCancel(); }}
    >
      <div className="create-colleague-dialog" role="dialog">
        <div className="create-colleague-header">
          <h3>{d.isNew ? localize("settings.assistants.createDialogTitle", "Create Assistant") : localize("settings.assistants.editDialogTitle", "Edit {0}", d.name)}</h3>
          <button type="button" className="create-colleague-close" onClick={onCancel} aria-label={localize("settings.assistants.close", "Close")}>
            <XCloseIcon size="md" />
          </button>
        </div>

        {null}
        {d.isNew && existingAgents.length > 0 && (
          <div className="create-colleague-tabs">
            <button
              className={`create-colleague-tab${tab === "create" ? " create-colleague-tab--active" : ""}`}
              onClick={() => setTab("create")}
            >
              {localize("settings.assistants.customCreateTab", "Custom Create")}
            </button>
            <button
              className={`create-colleague-tab${tab === "hire" ? " create-colleague-tab--active" : ""}`}
              onClick={() => setTab("hire")}
            >
              Hire from Experts
            </button>
          </div>
        )}

        {tab === "hire" ? (
          <div className="create-colleague-hire-body">
            <p className="create-colleague-hire-desc">{localize("settings.assistants.pickTemplateHint", "Select an existing expert as a template")}</p>
            <div className="create-colleague-hire-grid">
              {existingAgents.map((agent) => (
                <button
                  key={agent.path}
                  className="create-colleague-hire-card"
                  onClick={() => { onHireExpert(agent); }}
                >
                  <ColleagueAvatar index={agent.avatar} name={agent.name} size={40} />
                  <div className="create-colleague-hire-card-info">
                    <span className="create-colleague-hire-card-name">{agent.name}</span>
                    <span className="create-colleague-hire-card-desc">{agent.description ?? "(No description)"}</span>
                  </div>
                  <ChevronRightIcon size="sm" />
                </button>
              ))}
            </div>
          </div>
        ) : (
          <div className="create-colleague-body">
            {null}
            <div className="create-colleague-field">
              {null}
              <span className="create-colleague-label" id={`${fieldId}-avatar`}>{localize("settings.assistants.avatarLabel", "Avatar")}</span>
              <div className="create-colleague-avatar-picker" role="group" aria-labelledby={`${fieldId}-avatar`}>
                <ColleagueAvatar index={d.avatar} name={d.name || "?"} size={56} />
                <div className="create-colleague-avatar-grid">
                  {AVATAR_PRESETS.map((preset, i) => (
                    <button
                      key={i}
                      type="button"
                      className={`create-colleague-avatar-item${d.avatar === i + 1 ? " create-colleague-avatar-item--selected" : ""}`}
                      style={{ background: preset.bg }}
                      onClick={() => set("avatar", i + 1)}
                    >
                      {(d.name || "?").charAt(0).toUpperCase()}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {null}
            <div className="create-colleague-field">
              <label className="create-colleague-label" htmlFor={`${fieldId}-name`}>{localize("settings.assistants.nameLabel", "Name *")}</label>
              <input
                id={`${fieldId}-name`}
                type="text"
                className="create-colleague-input"
                value={d.name}
                onChange={(e) => set("name", e.target.value)}
                placeholder={localize("settings.assistants.namePlaceholder", "e.g. Code Review Specialist")}
              />
            </div>

            {null}
            <div className="create-colleague-field">
              <label className="create-colleague-label" htmlFor={`${fieldId}-desc`}>{localize("settings.assistants.descLabel", "Description")}</label>
              <input
                id={`${fieldId}-desc`}
                type="text"
                className="create-colleague-input"
                value={d.description}
                onChange={(e) => set("description", e.target.value)}
                placeholder={localize("settings.assistants.descPlaceholder", "One-sentence description of the assistant's role")}
              />
            </div>

            {null}
            <div className="create-colleague-field">
              {null}
              <span className="create-colleague-label" id={`${fieldId}-tags`}>{localize("settings.assistants.modelTagsLabel", "Model Capability Tags")}</span>
              <div className="create-colleague-tags" role="group" aria-labelledby={`${fieldId}-tags`}>
                {MODEL_TAGS.map((tag) => (
                  <button
                    key={tag.key}
                    type="button"
                    className={`create-colleague-tag${d.modelTags.includes(tag.key) ? " create-colleague-tag--on" : ""}`}
                    onClick={() => toggleTag(tag.key)}
                    title={tag.desc}
                  >
                    {tag.label}
                  </button>
                ))}
              </div>
            </div>

            {null}
            <div className="create-colleague-field">
              <label className="create-colleague-label" htmlFor={`${fieldId}-prompt`}>System Prompt</label>
              <textarea
                id={`${fieldId}-prompt`}
                className="create-colleague-textarea"
                value={d.systemPrompt}
                onChange={(e) => set("systemPrompt", e.target.value)}
                rows={6}
                placeholder={localize("settings.assistants.promptPlaceholder", "Define the assistant's role, tone, and behavioral rules...")}
              />
            </div>
          </div>
        )}

        <div className="create-colleague-footer">
          <button className="btn btn--ghost" onClick={onCancel}>Cancel</button>
          {tab === "create" && (
            <button
              className="btn btn--primary"
              onClick={() => onSave(d)}
              disabled={!d.name.trim() || !d.systemPrompt.trim()}
            >
              {d.isNew ? localize("settings.assistants.createButton", "Create") : localize("settings.assistants.saveButton", "Save")}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

function ColleagueAvatar({
  index, name, size = 40, overrideColor, status,
}: {
  index?: number;
  name: string;
  size?: number;
  overrideColor?: string;
  status?: StatusVariant;
}) {
  const initial = (name || "?").charAt(0).toUpperCase();
  const presetIndex = (index ?? 0) - 1;
  const preset = presetIndex >= 0 && presetIndex < AVATAR_PRESETS.length ? AVATAR_PRESETS[presetIndex] : null;
  const bg = overrideColor ?? preset?.bg ?? "#888";
  return (
    <div className="colleague-avatar" style={{ width: size, height: size }}>
      <div
        className="colleague-avatar-face"
        style={{ background: bg, fontSize: size * 0.42, width: size, height: size }}
        title={name}
      >
        {initial}
      </div>
      {status && (
        <span className={`colleague-avatar-dot colleague-avatar-dot--${status}`} />
      )}
    </div>
  );
}

function extractBody(raw: string): string {
  const trimmed = raw.trimStart();
  if (!trimmed.startsWith("---")) return raw;
  const afterOpen = trimmed.indexOf("\n");
  if (afterOpen === -1) return raw;
  const end = trimmed.indexOf("\n---", afterOpen);
  if (end === -1) return raw;
  return trimmed.slice(end + 4).trim();
}

function hashStr(s: string): number {
  let h = 0;
  for (let i = 0; i < s.length; i++) {
    h = (h * 31 + s.charCodeAt(i)) | 0;
  }
  return Math.abs(h);
}
