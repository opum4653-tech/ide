/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useEffect, useMemo, useState } from "react";
import { localize } from "@ninide/nls";
import { useProjectsStore, PLAN_COLUMNS, type PlanStatus, type AssetItem } from "@ninide/ui-state/projects-store";
import { SearchIcon } from "@ninide/ui-primitives/icons";
import { FileIcon } from "@/lib/files/fileIcons";
import { openPaths, openOne, invoke } from "@ninide/platform/electron-api";
import { collaborationSnapshot } from "@ninide/ui-contract/pi-client";
import { ProjectInputDialog } from "@ninide/ui-dialogs";
import { PromptDialog } from "@ninide/ui-dialogs";

function relativeActivityTime(iso: string): string {
  const minutes = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 60000));
  if (minutes < 1) return localize("shared.projectTabs.justNow", "just now");
  if (minutes < 60) return localize("shared.projectTabs.minutesAgo", "{0}m ago", minutes);
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return localize("shared.projectTabs.hoursAgo", "{0}h ago", hours);
  return localize("shared.projectTabs.daysAgo", "{0}d ago", Math.floor(hours / 24));
}

export function ActivityTab({ projectId }: { projectId: string }) {
  const [sub, setSub] = useState<"personal" | "member">("personal");
  const activities = useProjectsStore((s) => s.projects.find((p) => p.id === projectId)?.activities ?? []);
  return (
    <div className="pd-tab">
      <div className="pd-activity-switch">
        <button className={`pd-pill${sub === "personal" ? " pd-pill--on" : ""}`} onClick={() => setSub("personal")}>{localize("shared.projectTabs.activityPersonal", "Related to me")}</button>
        <button className={`pd-pill${sub === "member" ? " pd-pill--on" : ""}`} onClick={() => setSub("member")}>{localize("shared.projectTabs.activityMember", "Member activity")}</button>
      </div>
      {activities.filter((activity) => sub === "personal" || activity.kind === "member").length === 0 ? (
        <div className="pd-empty">{sub === "personal" ? localize("shared.projectTabs.noPersonalActivity", "No activity related to you") : localize("shared.projectTabs.noMemberActivity", "No member activity")}</div>
      ) : (
        <ul className="pd-activity-list">
          {activities.filter((activity) => sub === "personal" || activity.kind === "member").map((activity) => (
            <li className="pd-activity-item" key={activity.id}>
              <span className="pd-activity-item__text">{activity.text}</span>
              <time dateTime={activity.createdAt}>{relativeActivityTime(activity.createdAt)}</time>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

const COL_DOT: Record<PlanStatus, string> = {
  pending: "#bbb",
  in_progress: "#18a058",
  paused: "#f0a020",
  completed: "#18a058",
};

export function PlanTab({ projectId, onToast }: { projectId: string; onToast?: (message: string) => void }) {
  const plans = useProjectsStore((s) => s.projects.find((p) => p.id === projectId)?.plans ?? []);
  const addPlan = useProjectsStore((s) => s.addPlan);
  const movePlan = useProjectsStore((s) => s.movePlan);
  const removePlan = useProjectsStore((s) => s.removePlan);
  const updatePlanTags = useProjectsStore((s) => s.updatePlanTags);
  const project = useProjectsStore((s) => s.projects.find((p) => p.id === projectId));
  const addDataSource = useProjectsStore((s) => s.addDataSource);
  const removeDataSource = useProjectsStore((s) => s.removeDataSource);
  const [q, setQ] = useState("");
  const [ownerFilter, setOwnerFilter] = useState<"all" | "personal" | "shared">("all");
  const [sourceFilter, setSourceFilter] = useState<"all" | string>("all");
  const [newPlanStatus, setNewPlanStatus] = useState<PlanStatus | null>(null);
  const [tagsPrompt, setTagsPrompt] = useState<{ planId: string; currentTags: string[] } | null>(null);

  const sourceOptions = Array.from(new Set(plans.map((plan) => plan.source ?? "manual")));
  const visiblePlans = plans.filter((plan) => {
    const owner = plan.owner ?? "personal";
    const source = plan.source ?? "manual";
    return (ownerFilter === "all" || owner === ownerFilter)
      && (sourceFilter === "all" || source === sourceFilter)
      && `${plan.title} ${(plan.tags ?? []).join(" ")}`.toLowerCase().includes(q.toLowerCase());
  });

  const newTodo = () => {
    setNewPlanStatus("pending");
  };

  const addSource = async () => {
    const path = await openOne({ directory: true, multiple: false, title: localize("shared.projectTabs.selectDataSourceTitle", "Select Project Data Source") });
    if (!path) return;
    addDataSource(projectId, { path, label: path.split(/[\\/]/).pop() || path });
    onToast?.(localize("shared.projectTabs.dataSourceAdded", "Project data source added"));
  };

  const editPlanTags = (planId: string, currentTags: string[] = []) => {
    setTagsPrompt({ planId, currentTags });
  };

  return (
    <div className="pd-tab">
      <div className="pd-toolbar">
        <div className="pd-toolbar__left">
          <button className="pd-btn pd-btn--primary" onClick={newTodo}>{localize("shared.projectTabs.newTodoBtn", "+ New Todo")}</button>
          <button className="pd-btn" onClick={() => void addSource()}>{localize("shared.projectTabs.addSourceBtn", "+ Add Data Source")}</button>
        </div>
        <div className="pd-toolbar__right">
          <label className="pd-select-wrap">
            <span className="sr-only">{localize("shared.projectTabs.planOwnerAria", "Plan ownership")}</span>
            <select className="pd-btn" aria-label={localize("shared.projectTabs.planOwnerAria", "Plan ownership")} value={ownerFilter} onChange={(event) => setOwnerFilter(event.target.value as typeof ownerFilter)}>
              <option value="all">{localize("shared.projectTabs.allOwnership", "All ownership")}</option>
              <option value="personal">{localize("shared.projectTabs.personalPlan", "Personal plans")}</option>
              <option value="shared">{localize("shared.projectTabs.sharedPlan", "Shared plans")}</option>
            </select>
          </label>
          <label className="pd-select-wrap">
            <span className="sr-only">{localize("shared.projectTabs.planSourceAria", "Plan source")}</span>
            <select className="pd-btn" aria-label={localize("shared.projectTabs.planSourceAria", "Plan source")} value={sourceFilter} onChange={(event) => setSourceFilter(event.target.value)}>
              <option value="all">{localize("shared.projectTabs.allSources", "All sources")}</option>
              {sourceOptions.map((source) => <option value={source} key={source}>{source === "manual" ? localize("shared.projectTabs.manualSource", "Manual") : source}</option>)}
            </select>
          </label>
          <button className="pd-btn" onClick={() => {
            const pending = visiblePlans.filter((plan) => plan.status !== "completed");
            pending.forEach((plan) => movePlan(projectId, plan.id, "completed"));
            onToast?.(pending.length ? localize("shared.projectTabs.completedPlansCount", "Completed {0} plans", pending.length) : localize("shared.projectTabs.noPlansToComplete", "No plans to complete"));
          }}>{localize("shared.projectTabs.completeAllBtn", "Complete All")}</button>
          <label className="pd-search-inline-wrap">
            <SearchIcon size="sm" />
            <input className="pd-search-inline" aria-label={localize("shared.projectTabs.searchPlansAria", "Search plans")} placeholder={localize("shared.projectTabs.searchPlansPlaceholder", "Search plans")} value={q} onChange={(e) => setQ(e.target.value)} />
          </label>
        </div>
      </div>

      {project?.dataSources.length ? (
        <div className="pd-data-sources" aria-label={localize("shared.projectTabs.projectDataSourcesAria", "Project data sources")}>
          {project.dataSources.map((source) => (
            <span className="pd-data-source" key={source.id} title={source.path}>
              <FileIcon
                fileName={source.label}
                kind="directory"
                className="pd-asset-icon"
              />
              {source.label}
              <button type="button" aria-label={localize("shared.projectTabs.removeDataSourceAria", "Remove data source {0}", source.label)} onClick={() => removeDataSource(projectId, source.id)}>×</button>
            </span>
          ))}
        </div>
      ) : null}

      <div className="pd-board">
        {PLAN_COLUMNS.map((col) => {
          const cards = visiblePlans.filter((c) => c.status === col.status);
          return (
            <div className="pd-board-col" key={col.status}>
              <div className="pd-board-col__head">
                <span className="pd-board-col__dot" style={{ background: COL_DOT[col.status] }} />
                <span className="pd-board-col__label">{col.label}</span>
                <span className="pd-board-col__count">{cards.length}</span>
                <button
                  className="pd-board-col__add"
                  aria-label={localize("shared.projectTabs.newInColumnAria", "Create in {0}", col.label)}
                  onClick={() => setNewPlanStatus(col.status)}
                >
                  +
                </button>
              </div>
              <div className="pd-board-col__body">
                {cards.length === 0 ? (
                  <div className="pd-board-empty">
                    {col.status === "pending" ? localize("shared.projectTabs.noItemsStartHere", "No items yet. Add one here.") : localize("shared.projectTabs.noItems", "No items")}
                  </div>
                ) : (
                  cards.map((c) => (
                    <div className="pd-board-card" key={c.id}>
                      <span className="pd-board-card__title">{c.title}</span>
                      {c.tags?.length ? <div className="pd-entity-tags" aria-label={localize("shared.projectTabs.workspaceTagsAria", "Workspace tags for {0}", c.title)}>{c.tags.map((tag) => <span key={tag}>{tag}</span>)}</div> : null}
                      <div className="pd-board-card__acts">
                        {PLAN_COLUMNS.filter((x) => x.status !== c.status).map((x) => (
                          <button
                            key={x.status}
                            className="pd-board-card__move"
                            title={localize("shared.projectTabs.moveTo", "Move to {0}", x.label)}
                            onClick={() => movePlan(projectId, c.id, x.status)}
                          >
                            →{x.label}
                          </button>
                        ))}
                        <button className="pd-board-card__tag" onClick={() => editPlanTags(c.id, c.tags)}>{c.tags?.length ? localize("shared.projectTabs.editTags", "Edit tags") : localize("shared.projectTabs.addTags", "Add tags")}</button>
                        <button className="pd-board-card__del" aria-label={localize("shared.projectTabs.deleteAria", "Delete")} onClick={() => removePlan(projectId, c.id)}>×</button>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          );
        })}
      </div>
      {newPlanStatus && (
        <ProjectInputDialog
          title={localize("shared.projectTabs.newTodoInColTitle", "New Todo in {0}", PLAN_COLUMNS.find((column) => column.status === newPlanStatus)?.label ?? "")}
          label={localize("shared.projectTabs.todoTitleLabel", "Todo title")}
          placeholder={localize("shared.projectTabs.todoTitlePlaceholder", "e.g. Prepare acceptance checklist")}
          onCancel={() => setNewPlanStatus(null)}
          onConfirm={(title) => {
            addPlan(projectId, title, newPlanStatus);
            setNewPlanStatus(null);
          }}
        />
      )}
      {tagsPrompt && (
        <PromptDialog
          open
          title={localize("shared.projectTabs.editPlanTagsTitle", "Edit Plan Workspace Tags")}
          description={localize("shared.projectTabs.editTagsDescription", "Separate multiple tags with commas; leave empty to clear.")}
          placeholder={localize("shared.projectTabs.tagsPlaceholder", "tag-1, tag-2")}
          defaultValue={tagsPrompt.currentTags.join(", ")}
          confirmLabel={localize("shared.projectTabs.save", "Save")}
          onConfirm={(value) => {
            updatePlanTags(projectId, tagsPrompt.planId, value.split(","));
            onToast?.(localize("shared.projectTabs.planTagsUpdated", "Plan workspace tags updated"));
            setTagsPrompt(null);
          }}
          onCancel={() => setTagsPrompt(null)}
        />
      )}
    </div>
  );
}

export function TaskTab({ projectId }: { projectId: string }) {
  const tasks = useProjectsStore((s) => s.projects.find((p) => p.id === projectId)?.tasks ?? []);
  const addTask = useProjectsStore((s) => s.addTask);
  const removeTask = useProjectsStore((s) => s.removeTask);
  const updateTaskTags = useProjectsStore((s) => s.updateTaskTags);
  const [q, setQ] = useState("");
  const [scopeFilter, setScopeFilter] = useState<"all" | "personal" | "shared">("all");
  const [sourceFilter, setSourceFilter] = useState<"all" | string>("all");
  const [newTaskOpen, setNewTaskOpen] = useState(false);
  const collaborationTaskIds = tasks.map((task) => task.collaborationTaskId).filter((id): id is string => Boolean(id));
  const collaborationTaskKey = collaborationTaskIds.join(",");
  const [collaborationStatuses, setCollaborationStatuses] = useState<Record<string, string>>({});

  useEffect(() => {
    let active = true;
    if (!collaborationTaskIds.length) {
      setCollaborationStatuses({});
      return () => { active = false; };
    }
    void collaborationSnapshot().then((snapshot) => {
      if (!active) return;
      const next = Object.fromEntries(snapshot.tasks
        .filter((task) => collaborationTaskIds.includes(task.taskId))
        .map((task) => [task.taskId, task.status]));
      setCollaborationStatuses(next);
    }).catch(() => {
      if (active) setCollaborationStatuses({});
    });
    return () => { active = false; };
  }, [collaborationTaskKey]);

  const sourceOptions = Array.from(new Set(tasks.map((task) => task.source)));
  const filtered = tasks.filter((task) =>
    (scopeFilter === "all" || task.scope === scopeFilter)
    && (sourceFilter === "all" || task.source === sourceFilter)
    && `${task.title} ${(task.tags ?? []).join(" ")}`.toLowerCase().includes(q.toLowerCase()));

  const newTask = () => {
    setNewTaskOpen(true);
  };
  const [tagsPrompt, setTagsPrompt] = useState<{ taskId: string; currentTags: string[] } | null>(null);

  const editTaskTags = (taskId: string, currentTags: string[] = []) => {
    setTagsPrompt({ taskId, currentTags });
  };

  return (
    <>
    <div className="pd-tab">
      <div className="pd-toolbar">
        <div className="pd-toolbar__left">
          <label className="pd-select-wrap">
            <span className="sr-only">{localize("shared.projectTabs.taskOwnerAria", "Task ownership")}</span>
            <select className="pd-btn" aria-label={localize("shared.projectTabs.taskOwnerAria", "Task ownership")} value={scopeFilter} onChange={(event) => setScopeFilter(event.target.value as typeof scopeFilter)}>
              <option value="all">{localize("shared.projectTabs.allTasks", "All tasks")}</option>
              <option value="personal">{localize("shared.projectTabs.personalTasks", "Personal tasks")}</option>
              <option value="shared">{localize("shared.projectTabs.sharedTasks", "Shared tasks")}</option>
            </select>
          </label>
          <label className="pd-select-wrap">
            <span className="sr-only">{localize("shared.projectTabs.taskSourceAria", "Task source")}</span>
            <select className="pd-btn" aria-label={localize("shared.projectTabs.taskSourceAria", "Task source")} value={sourceFilter} onChange={(event) => setSourceFilter(event.target.value)}>
              <option value="all">{localize("shared.projectTabs.allSources", "All sources")}</option>
              {sourceOptions.map((source) => <option value={source} key={source}>{source}</option>)}
            </select>
          </label>
          <span className="pd-toolbar__hint">{localize("shared.projectTabs.privateTasksHint", "Your tasks stay private unless you share them")}</span>
        </div>
        <div className="pd-toolbar__right">
          <input className="pd-search-inline" placeholder={localize("shared.projectTabs.searchTasksPlaceholder", "Search task titles")} value={q} onChange={(e) => setQ(e.target.value)} />
          <button className="pd-btn pd-btn--primary" onClick={newTask}>{localize("shared.projectTabs.newTaskBtn", "+ New Task")}</button>
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className="pd-empty">{q ? localize("shared.projectTabs.noMatchingTasks", "No matching tasks") : localize("shared.projectTabs.noTasksHint", "No tasks yet. Click \"+ New Task\" to get started.")}</div>
      ) : (
        <ul className="pd-task-list">
          {filtered.map((t) => (
            <li className="pd-task-item" key={t.id}>
              <span className="pd-task-item__title">{t.title}</span>
              <span className="pd-task-item__meta">
                {t.scope === "personal" ? localize("shared.projectTabs.personal", "Personal") : localize("shared.projectTabs.shared", "Shared")} · {t.source}
                {t.collaborationTaskId ? ` · ${localize("shared.projectTabs.collabPrefix", "Buddy Collab")} · ${collaborationStatuses[t.collaborationTaskId] ?? localize("shared.projectTabs.syncing", "Syncing")}` : ""}
              </span>
              {t.tags?.length ? <span className="pd-entity-tags" aria-label={localize("shared.projectTabs.workspaceTagsAria", "Workspace tags for {0}", t.title)}>{t.tags.map((tag) => <span key={tag}>{tag}</span>)}</span> : null}
              <button className="pd-task-item__tag" type="button" onClick={() => editTaskTags(t.id, t.tags)}>{t.tags?.length ? localize("shared.projectTabs.editTags", "Edit tags") : localize("shared.projectTabs.addTags", "Add tags")}</button>
              {t.collaborationTaskId ? (
                <span className="pd-task-item__canonical" title={localize("shared.projectTabs.collabManagedTitle", "Buddy tasks must be controlled from the assistant workbench")}>{localize("shared.projectTabs.managedByAssistant", "Assistant-managed")}</span>
              ) : (
                <button className="pd-task-item__del" aria-label={localize("shared.projectTabs.deleteAria", "Delete")} onClick={() => removeTask(projectId, t.id)}>×</button>
              )}
            </li>
          ))}
        </ul>
      )}
      {newTaskOpen && (
        <ProjectInputDialog
          title={localize("shared.projectTabs.newTaskDialogTitle", "New Task")}
          label={localize("shared.projectTabs.taskTitleLabel", "Task title")}
          placeholder={localize("shared.projectTabs.taskTitlePlaceholder", "e.g. Verify Electron startup flow")}
          onCancel={() => setNewTaskOpen(false)}
          onConfirm={(title) => {
            addTask(projectId, title);
            setNewTaskOpen(false);
          }}
        />
      )}
    </div>
      {tagsPrompt && (
        <PromptDialog
          open
          title={localize("shared.projectTabs.editTaskTagsTitle", "Edit Task Workspace Tags")}
          description={localize("shared.projectTabs.editTagsDescription", "Separate multiple tags with commas; leave empty to clear.")}
          placeholder={localize("shared.projectTabs.tagsPlaceholder", "tag-1, tag-2")}
          defaultValue={tagsPrompt.currentTags.join(", ")}
          confirmLabel={localize("shared.projectTabs.save", "Save")}
          onConfirm={(value) => {
            updateTaskTags(projectId, tagsPrompt.taskId, value.split(","));
            setTagsPrompt(null);
          }}
          onCancel={() => setTagsPrompt(null)}
        />
      )}
    </>
  );
}

const QUOTA_TOTAL_MB = 5 * 1024;  

function fmtSize(mb: number): string {
  return mb >= 1024 ? `${(mb / 1024).toFixed(2)} GB` : `${mb.toFixed(2)} MB`;
}

function estimateUsed(assets: AssetItem[]): number {
  const bytes = assets.reduce((sum, asset) => sum + (asset.sizeBytes ?? 0), 0);
  return bytes / (1024 * 1024);
}

export function AssetsTab({ projectId, onToast }: { projectId: string; onToast?: (message: string) => void }) {
  const assets = useProjectsStore((s) => s.projects.find((p) => p.id === projectId)?.assets ?? []);
  const addAsset = useProjectsStore((s) => s.addAsset);
  const removeAsset = useProjectsStore((s) => s.removeAsset);
  const [q, setQ] = useState("");
  const [kindFilter, setKindFilter] = useState<"all" | AssetItem["kind"]>("all");
  const [removingAssetId, setRemovingAssetId] = useState<string | null>(null);
  const [newFolderOpen, setNewFolderOpen] = useState(false);

  const used = useMemo(() => estimateUsed(assets), [assets]);

  const newFolder = async () => {
    const project = useProjectsStore.getState().projects.find((item) => item.id === projectId);
    if (!project?.cwd) return;
    setNewFolderOpen(true);
  };

  const createFolder = async (name: string) => {
    const project = useProjectsStore.getState().projects.find((item) => item.id === projectId);
    if (!project?.cwd) return;
    try {
      const path = await invoke<string>("shellfs:mkdir", { path: name.trim(), workspaceRoot: project.cwd });
      addAsset(projectId, { name: name.trim(), kind: "folder", path });
      setNewFolderOpen(false);
    } catch (error) {
      onToast?.(localize("shared.projectTabs.createFolderFailed", "Failed to create folder: {0}", String(error).replace(/^Error:\s*/, "")));
    }
  };
  const upload = async () => {
    const project = useProjectsStore.getState().projects.find((item) => item.id === projectId);
    const workspaceRoot = project?.cwd;
    if (!workspaceRoot) return;
    const files = await openPaths({ multiple: true, directory: false, title: localize("shared.projectTabs.selectFilesToImport", "Select Files to Import into Project") });
    for (const sourcePath of files) {
      try {
        const imported = await invoke<{ path: string; name: string; size: number }>("shellfs:import-file", { sourcePath, workspaceRoot });
        const ext = imported.name.includes(".") ? imported.name.split(".").pop()?.toUpperCase() : undefined;
        addAsset(projectId, { name: imported.name, kind: "file", ext, sizeBytes: imported.size, sizeLabel: formatBytes(imported.size), path: imported.path });
      } catch (error) {
        onToast?.(localize("shared.projectTabs.importFailed", "Import failed: {0}", String(error).replace(/^Error:\s*/, "")));
      }
    }
  };

  const rows = assets.filter((asset) =>
    (kindFilter === "all" || asset.kind === kindFilter)
    && asset.name.toLowerCase().includes(q.toLowerCase()));

  const deleteAsset = async (asset: AssetItem) => {
    if (removingAssetId) return;
    setRemovingAssetId(asset.id);
    try {
      const project = useProjectsStore.getState().projects.find((item) => item.id === projectId);
      if (asset.path) await invoke("shellfs:remove", { path: asset.path, workspaceRoot: project?.cwd });
      removeAsset(projectId, asset.id);
    } catch (error) {
      onToast?.(localize("shared.projectTabs.deleteAssetFailed", "Delete failed; asset record preserved: {0}", String(error).replace(/^Error:\s*/, "")));
    } finally {
      setRemovingAssetId(null);
    }
  };

  return (
    <div className="pd-tab">
      <div className="pd-toolbar">
        <div className="pd-toolbar__left">
          <button className="pd-btn" onClick={newFolder}>{localize("shared.projectTabs.newFolderBtn", "New Folder")}</button>
          <button className="pd-btn" onClick={upload}>{localize("shared.projectTabs.uploadFilesBtn", "Upload Files")}</button>
          <span className="pd-toolbar__hint">
            {localize("shared.projectTabs.storageUsed", "Storage used {0} / {1}", fmtSize(used), fmtSize(QUOTA_TOTAL_MB))}
          </span>
        </div>
        <div className="pd-toolbar__right">
          <label className="pd-select-wrap">
            <span className="sr-only">{localize("shared.projectTabs.assetTypeAria", "Asset type")}</span>
            <select className="pd-btn" aria-label={localize("shared.projectTabs.assetTypeAria", "Asset type")} value={kindFilter} onChange={(event) => setKindFilter(event.target.value as typeof kindFilter)}>
              <option value="all">{localize("shared.projectTabs.allTypes", "All types")}</option>
              <option value="folder">{localize("shared.projectTabs.folderType", "Folder")}</option>
              <option value="file">{localize("shared.projectTabs.fileType", "File")}</option>
            </select>
          </label>
          <input className="pd-search-inline" placeholder={localize("shared.projectTabs.searchAssetsPlaceholder", "Search files or folders...")} value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
      </div>

      {newFolderOpen && (
        <ProjectInputDialog
          title={localize("shared.projectTabs.newFolderDialogTitle", "New Folder")}
          label={localize("shared.projectTabs.folderNameLabel", "Folder name")}
          placeholder={localize("shared.projectTabs.folderNamePlaceholder", "e.g. deliverables")}
          onCancel={() => setNewFolderOpen(false)}
          onConfirm={(name) => void createFolder(name)}
        />
      )}
      <table className="pd-asset-table">
        <thead>
          <tr>
            <th className="pd-asset-table__name">{localize("shared.projectTabs.colName", "Name")}</th>
            <th>{localize("shared.projectTabs.colType", "Type")}</th>
            <th>{localize("shared.projectTabs.colUpdater", "Updated by")}</th>
            <th>{localize("shared.projectTabs.colUpdatedAt", "Updated")}</th>
            <th>{localize("shared.projectTabs.colSize", "Size")}</th>
            <th></th>
          </tr>
        </thead>
        <tbody>
          {rows.length === 0 ? (
            <tr>
              <td className="pd-asset-empty" colSpan={6}>{localize("shared.projectTabs.noAssetsHint", "No assets yet. Click \"Upload Files\" or \"New Folder\" to begin.")}</td>
            </tr>
          ) : (
            rows.map((a) => (
              <tr key={a.id}>
                <td className="pd-asset-table__name">
                  <FileIcon
                    fileName={a.name}
                    kind={a.kind === "folder" ? "directory" : "file"}
                    className="pd-asset-icon"
                  />
                  {a.name}
                </td>
                <td>{a.kind === "folder" ? localize("shared.projectTabs.folderType", "Folder") : a.ext ?? localize("shared.projectTabs.fileType", "File")}</td>
                <td>{a.updater ?? "-"}</td>
                <td>{a.updatedAt ? relTime(a.updatedAt) : "-"}</td>
                <td>{a.kind === "folder" ? "-" : a.sizeLabel ?? "-"}</td>
                <td>
              <button className="pd-asset-del" aria-label={localize("shared.projectTabs.deleteNamedAria", "Delete {0}", a.name)} disabled={removingAssetId === a.id} onClick={() => void deleteAsset(a)}>×</button>
                </td>
              </tr>
            ))
          )}
        </tbody>
      </table>
    </div>
  );
}

function formatBytes(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  if (bytes >= 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${bytes} B`;
}

function relTime(iso: string): string {
  const diff = Date.now() - new Date(iso).getTime();
  const m = Math.floor(diff / 60000);
  if (m < 1) return localize("shared.projectTabs.justNow", "just now");
  if (m < 60) return localize("shared.projectTabs.minutesAgo", "{0}m ago", m);
  const h = Math.floor(m / 60);
  if (h < 24) return localize("shared.projectTabs.hoursAgo", "{0}h ago", h);
  return localize("shared.projectTabs.daysAgo", "{0}d ago", Math.floor(h / 24));
}
