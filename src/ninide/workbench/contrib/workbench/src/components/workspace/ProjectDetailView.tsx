/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useEffect, useMemo, useState } from "react";
import { localize } from "@ninide/nls";
import {
  useProjectsStore,
  type ProjectMeta,
  type RefItem,
} from "@ninide/ui-state/projects-store";
import {
  ConfigRow,
  RefPickerDialog,
  useLiveProjectPickerOptions,
} from "@ninide/ui-shared";
import { ActivityTab, PlanTab, TaskTab, AssetsTab } from "@ninide/ui-shared";
import { ProjectCollaborationTab } from "./ProjectCollaborationTab";
import { AutomationPanel } from "@ninide/ui-automation";
import { ProjectInputDialog } from "@ninide/ui-dialogs";
import { Composer } from "@ninide/ui-conversation";
import { RendererContributionView } from "./RendererContributionView";
import type { ModelOption } from "../pickers/ModelSelector";
import { useRendererContributions } from "@/lib/runtime/rendererPluginRuntime";
import { FolderIcon } from "@ninide/ui-primitives/icons";
import { casdoorOpenMembershipManagement } from "@/lib/casdoor/casdoorClient";

type TabKey = "activity" | "plan" | "task" | "collaboration" | "asset" | `plugin:${string}`;
type DrawerKey = "instruction" | "tags" | "connectors" | "experts" | "skills" | "automation";

const TABS: { key: TabKey; label: string }[] = [
  { key: "activity", label: "Activity" },
  { key: "plan", label: "Plans" },
  { key: "task", label: "Tasks" },
  { key: "collaboration", label: "Buddy Collab" },
  { key: "asset", label: "Assets" },
];

const CONFIG_CARDS: { key: DrawerKey; title: string; desc: string }[] = [
  { key: "instruction", title: "Instructions", desc: "Set project context and guidelines for AI collaboration" },
  { key: "tags", title: "Workspace Tags", desc: "Link the project with unified workflows for mail, tasks, and plans" },
  { key: "connectors", title: "Connectors", desc: "Connect external services to extend AI capabilities" },
  { key: "experts", title: "Experts", desc: "Configure project experts for specialized member workflows" },
  { key: "skills", title: "Skills", desc: "Configure project skills for accurate task execution" },
  { key: "automation", title: "Automations", desc: "Run scheduled tasks automatically with AI" },
];

export function ProjectDetailView({
  project,
  onBack,
  onToast,
  onStartConversation,
  modelId,
  autoModelMode,
  models,
  onModelChange,
  onAutoModelModeChange,
  onNavigate,
}: {
  project: ProjectMeta;
  onBack: () => void;
  onToast?: (msg: string) => void;
   
  onStartConversation?: (projectId: string, message: string) => void;
  modelId?: string;
  autoModelMode?: boolean;
  models?: ModelOption[];
  onModelChange?: (id: string) => void;
  onAutoModelModeChange?: (enabled: boolean) => void | Promise<void>;
  onNavigate?: (label: string) => void;
}) {
   
  const live = useProjectsStore((s) => s.projects.find((p) => p.id === project.id)) ?? project;
  const updateConfig = useProjectsStore((s) => s.updateConfig);
  const addMember = useProjectsStore((s) => s.addMember);

  const [tab, setTab] = useState<TabKey>("activity");
  const [drawer, setDrawer] = useState<DrawerKey | null>(null);
  const [membersOpen, setMembersOpen] = useState(false);
  const [inviteOpen, setInviteOpen] = useState(false);
  const [pickerFor, setPickerFor] = useState<null | "connectors" | "experts" | "skills">(null);
  const [automationOpen, setAutomationOpen] = useState(false);
  const pickerOptions = useLiveProjectPickerOptions();
  const projectContributions = useRendererContributions("project");
  const projectTabs = useMemo(
    () => projectContributions
      .filter((contribution) => typeof contribution.payload.projectTab === "string" && contribution.payload.projectTab.trim())
      .sort((left, right) => Number(left.payload.order ?? 1000) - Number(right.payload.order ?? 1000)
        || (left.payload.label ?? left.payload.title ?? left.id).localeCompare(right.payload.label ?? right.payload.title ?? right.id)),
    [projectContributions],
  );

  const setPicked = (k: typeof pickerFor, items: RefItem[]) => {
    if (!k) return;
    if (k === "connectors") updateConfig(live.id, { connectors: items });
    else if (k === "experts") updateConfig(live.id, { experts: items });
    else updateConfig(live.id, { skills: items });
    setPickerFor(null);
  };

  const invite = () => {
    if (live.enterpriseResourceId) {
      void casdoorOpenMembershipManagement()
        .then(() => onToast?.(localize("workbench.projectDetail.openedCasdoorConsole", "Opened Casdoor admin console; invite members or configure groups in the active tenant")))
        .catch((error) => onToast?.(localize("workbench.projectDetail.openMembersFailed", "Failed to open enterprise membership console: {0}", String(error).replace(/^Error:\s*/, ""))));
      setMembersOpen(false);
      return;
    }
    setInviteOpen(true);
  };

  const handleComposerSend = (text: string) => {
    if (onStartConversation) {
      onStartConversation(live.id, text);
    } else {
      const preview = text.slice(0, 20);
      const suffix = text.length > 20 ? "..." : "";
      onToast?.(localize("workbench.projectDetail.sessionNotConnected", "Project session disconnected; message not sent: {0}{1}", preview, suffix));
    }
  };

  return (
    <div className="pd-page">
      <header className="pd-topbar">
        <div className="pd-crumb">
          <FolderIcon size="sm" />
          <button className="pd-crumb__link" onClick={onBack}>{localize("workbench.projectDetail.breadcrumbProjects", "Projects")}</button>
          <span className="pd-crumb__sep">/</span>
          <span className="pd-crumb__name">{live.name}</span>
        </div>
        <div className="pd-topbar__right">
          <button className="pd-invite" onClick={() => setMembersOpen((v) => !v)}>{localize("workbench.projectDetail.addMember", "Add Member")}</button>
          {membersOpen && (
            <div className="pd-members-pop">
              <div className="pd-members-pop__head">{localize("workbench.projectDetail.projectMembers", "Project Members")}</div>
              {live.members.length === 0 ? (
                <div className="pd-members-pop__empty">{localize("workbench.projectDetail.noMembers", "No members yet")}</div>
              ) : (
                live.members.map((m) => (
                  <div className="pd-members-pop__item" key={m}>{m}</div>
                ))
              )}
              <button className="pd-members-pop__add" onClick={invite}>{localize("workbench.projectDetail.addLocalMember", "+ Add Local Member")}</button>
            </div>
          )}
        </div>
      </header>

      <div className="pd-body">
        <div className="pd-main">
          <div className="pd-tabs-row">
            <nav className="pd-tabs">
              {TABS.map((t) => (
                <button
                  key={t.key}
                  className={`pd-tab-btn${tab === t.key ? " pd-tab-btn--on" : ""}`}
                  onClick={() => setTab(t.key)}
                >
                  {t.label}
                </button>
              ))}
              {projectTabs.map((contribution) => (
                <button
                  key={contribution.id}
                  className={`pd-tab-btn${tab === `plugin:${contribution.id}` ? " pd-tab-btn--on" : ""}`}
                  onClick={() => setTab(`plugin:${contribution.id}` as TabKey)}
                  title={contribution.payload.description ?? contribution.payload.label ?? contribution.id}
                >
                  {contribution.payload.label ?? contribution.payload.title ?? contribution.id}
                </button>
              ))}
            </nav>
            <button className="pd-config-toggle" title={localize("workbench.projectDetail.refreshActivityTitle", "Refresh activity")} onClick={() => onToast?.(localize("workbench.projectDetail.activityRefreshed", "Activity refreshed"))}>↻</button>
          </div>

          <div className="pd-tab-content">
            {tab === "activity" && <ActivityTab projectId={live.id} />}
            {tab === "plan" && <PlanTab projectId={live.id} onToast={onToast} />}
            {tab === "task" && <TaskTab projectId={live.id} />}
            {tab === "collaboration" && <ProjectCollaborationTab projectId={live.id} projectName={live.name} onToast={onToast} />}
            {tab === "asset" && <AssetsTab projectId={live.id} onToast={onToast} />}
            {projectTabs.map((contribution) => tab === `plugin:${contribution.id}` && (
              <RendererContributionView
                key={contribution.id}
                contribution={contribution}
                onPlaceholder={onToast}
                context={{ projectId: live.id, projectName: live.name }}
              />
            ))}
          </div>

          <ProjectComposer
            onSend={handleComposerSend}
            onToast={onToast}
            modelId={modelId}
            autoModelMode={autoModelMode}
            models={models}
            onModelChange={onModelChange}
            onAutoModelModeChange={onAutoModelModeChange}
          />
        </div>

        <aside className="pd-side">
          <h3 className="pd-side__title">{localize("workbench.projectDetail.projectConfig", "Project Configuration")}</h3>
          {CONFIG_CARDS.map((c) => (
            <button key={c.key} className="pd-config-card" onClick={() => setDrawer(c.key)}>
              <div className="pd-config-card__head">
                <span className="pd-config-card__title">{c.title}</span>
                <span className="pd-config-card__plus">+</span>
              </div>
              <div className="pd-config-card__desc">{c.desc}</div>
            </button>
          ))}
        </aside>
      </div>

      {drawer && (
        <ConfigDrawer
          drawer={drawer}
          project={live}
          onClose={() => setDrawer(null)}
          onOpenPicker={(k) => setPickerFor(k)}
          onOpenAutomation={() => setAutomationOpen(true)}
        />
      )}

      {pickerFor && (
        <RefPickerDialog
          title={
            pickerFor === "connectors"
              ? localize("workbench.projectDetail.connectorsLabel", "Connectors")
              : pickerFor === "experts"
                ? localize("workbench.projectDetail.expertsLabel", "Experts")
                : localize("workbench.projectDetail.skillsLabel", "Skills")
          }
          options={pickerOptions[pickerFor]}
          selected={pickerFor === "connectors" ? live.connectors : pickerFor === "experts" ? live.experts : live.skills}
          onCancel={() => setPickerFor(null)}
          onConfirm={(items) => setPicked(pickerFor, items)}
        />
      )}
      {null}
      {automationOpen && (
        <div
          className="modal-overlay"
          role="presentation"
          onClick={(e) => { if (e.target === e.currentTarget) setAutomationOpen(false); }}
        >
          <div className="proj-automation-modal" role="dialog" aria-label={localize("workbench.projectDetail.automationTitle", "Automation Management")}>
            <div className="proj-automation-modal__head">
              <h3>{localize("workbench.projectDetail.automationTitle", "Automation Management")}</h3>
              <button type="button" className="create-colleague-close" onClick={() => setAutomationOpen(false)} aria-label={localize("workbench.projectDetail.close", "Close")}>×</button>
            </div>
            <AutomationPanel onToast={onToast} />
          </div>
        </div>
      )}
      {inviteOpen && (
        <ProjectInputDialog
          title={localize("workbench.projectDetail.addMemberDialogTitle", "Add Project Member")}
          label={localize("workbench.projectDetail.memberNameOrEmailLabel", "Name or email")}
          placeholder={localize("workbench.projectDetail.memberNameOrEmailPlaceholder", "e.g. name@example.com")}
          onCancel={() => setInviteOpen(false)}
          onConfirm={(name) => {
            addMember(live.id, name);
            setInviteOpen(false);
            setMembersOpen(false);
            onToast?.(localize("workbench.projectDetail.addedLocalMember", "Added local member: {0}", name));
          }}
        />
      )}
    </div>
  );
}

function ConfigDrawer({
  drawer, project, onClose, onOpenPicker, onOpenAutomation,
}: {
  drawer: DrawerKey;
  project: ProjectMeta;
  onClose: () => void;
  onOpenPicker: (k: "connectors" | "experts" | "skills") => void;
  onOpenAutomation: () => void;
}) {
  const updateConfig = useProjectsStore((s) => s.updateConfig);
  const updateProjectTags = useProjectsStore((s) => s.updateProjectTags);
  const card = CONFIG_CARDS.find((c) => c.key === drawer)!;

  return (
    <div
      className="modal-overlay"
      role="presentation"
      onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}
    >
      <div className="create-colleague-dialog proj-drawer" role="dialog">
        <div className="create-colleague-header">
          <h3>{card.title}</h3>
          <button type="button" className="create-colleague-close" onClick={onClose} aria-label={localize("workbench.projectDetail.close", "Close")}>×</button>
        </div>
        <div className="create-colleague-body">
          {drawer === "instruction" && (
            <textarea
              className="create-colleague-textarea"
              rows={8}
              value={project.instructions ?? ""}
              onChange={(e) => updateConfig(project.id, { instructions: e.target.value })}
              placeholder={localize("workbench.projectDetail.instructionsPlaceholder", "Set project context and guidelines for effective AI collaboration...")}
              autoFocus
            />
          )}
          {drawer === "tags" && (
            <label className="proj-tags-editor">
              <span>{localize("workbench.projectDetail.tagsLabel", "Project tags (comma-separated)")}</span>
              <input
                className="pd-search-inline"
                value={project.tags?.join(", ") ?? ""}
                onChange={(event) => updateProjectTags(project.id, event.target.value.split(","))}
                placeholder={localize("workbench.projectDetail.tagsPlaceholder", "e.g. client, priority, mail")}
                autoFocus
              />
              <small>{localize("workbench.projectDetail.tagsHint", "These are NinIDE local workspace tags and do not modify native Gmail or Outlook labels.")}</small>
            </label>
          )}
          {drawer === "connectors" && (
            <ConfigRow label={localize("workbench.projectDetail.connectorsLabel", "Connectors")} items={project.connectors} onAdd={() => onOpenPicker("connectors")} onRemove={(id) => updateConfig(project.id, { connectors: project.connectors.filter((x) => x.id !== id) })} />
          )}
          {drawer === "experts" && (
            <ConfigRow label={localize("workbench.projectDetail.expertsLabel", "Experts")} items={project.experts} onAdd={() => onOpenPicker("experts")} onRemove={(id) => updateConfig(project.id, { experts: project.experts.filter((x) => x.id !== id) })} />
          )}
          {drawer === "skills" && (
            <ConfigRow label={localize("workbench.projectDetail.skillsLabel", "Skills")} items={project.skills} onAdd={() => onOpenPicker("skills")} onRemove={(id) => updateConfig(project.id, { skills: project.skills.filter((x) => x.id !== id) })} />
          )}
          {drawer === "automation" && (
            <div className="proj-drawer-empty">
              <p>{localize("workbench.projectDetail.noAutomationRules", "No automation rules yet.")}</p>
              <button className="btn btn--ghost" onClick={onOpenAutomation}>{localize("workbench.projectDetail.openAutomationMgmt", "Open Automation Management")}</button>
            </div>
          )}
        </div>
        <div className="create-colleague-footer">
          <button className="btn btn--primary" onClick={onClose}>{localize("workbench.projectDetail.done", "Done")}</button>
        </div>
      </div>
    </div>
  );
}

function ProjectComposer({
  onSend,
  onToast,
  modelId,
  autoModelMode,
  models,
  onModelChange,
  onAutoModelModeChange,
}: {
  onSend: (text: string) => void;
  onToast?: (message: string) => void;
  modelId?: string;
  autoModelMode?: boolean;
  models?: ModelOption[];
  onModelChange?: (id: string) => void;
  onAutoModelModeChange?: (enabled: boolean) => void | Promise<void>;
}) {
  return (
    <Composer
      streaming={false}
      onSend={onSend}
      onCancel={() => {}}
      onToast={onToast}
      onPlaceholder={(action) => onToast?.(`${action} is not available on the project page.`)}
      modelId={modelId}
      autoModelMode={autoModelMode}
      models={models}
      onModelChange={onModelChange}
      onAutoModelModeChange={onAutoModelModeChange}
    />
  );
}
