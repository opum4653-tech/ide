/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useEffect, useRef, useState } from "react";
import { localize } from "@ninide/nls";
import { AddIcon, SearchIcon, MoreDotsIcon, ChevronDownIcon } from "@ninide/ui-primitives/icons";
import { Skeleton } from "@ninide/ui-primitives";
import heroImg from "@/assets/landingHero.png";
import { useProjectsStore, type ProjectMeta, type RefItem } from "@ninide/ui-state/projects-store";
import {
  TEMPLATE_OPTIONS,
  getTemplate,
  ConfigRow,
  RefPickerDialog,
  useOutsideClose,
  useLiveProjectPickerOptions,
} from "@ninide/ui-shared";
import { ProjectDetailView, type ModelOption } from "@ninide/ui-workbench";
import { casdoorCreateResource, casdoorDeleteResource, casdoorListResources, casdoorStatus, casdoorUpdateResource } from "@/lib/casdoor/casdoorClient";
import type { CasdoorSessionView } from "@/lib/casdoor/casdoorClient";
import { confirm, listen, openOne } from "@ninide/platform/electron-api";
import { ProjectConfirmDialog, ProjectInputDialog } from "@ninide/ui-dialogs";

interface ProjectsPanelProps {
  cwd?: string;
  onSelectWorkspace?: (cwd: string) => void;
  onToast?: (msg: string) => void;
  onStartProject?: (project: ProjectMeta) => void;
   
  onStartProjectConversation?: (projectId: string, message: string) => void;
  modelId?: string;
  autoModelMode?: boolean;
  models?: ModelOption[];
  onModelChange?: (id: string) => void;
  onAutoModelModeChange?: (enabled: boolean) => void | Promise<void>;
  onNavigate?: (label: string) => void;
}

const FROM_TEMPLATES = TEMPLATE_OPTIONS.filter((t) => t.id !== "custom");

export function ProjectsPanel({
  onSelectWorkspace,
  onToast,
  onStartProjectConversation,
  modelId,
  autoModelMode,
  models,
  onModelChange,
  onAutoModelModeChange,
  onNavigate,
}: ProjectsPanelProps) {
  const projects = useProjectsStore((s) => s.projects);
  const rename = useProjectsStore((s) => s.rename);
  const remove = useProjectsStore((s) => s.remove);
  const activeProjectId = useProjectsStore((s) => s.activeProjectId);
  const setActiveProjectId = useProjectsStore((s) => s.setActiveProjectId);
  const setProjectScope = useProjectsStore((s) => s.setScope);
  const replaceEnterpriseProjects = useProjectsStore((s) => s.replaceEnterpriseProjects);
  const [enterpriseContext, setEnterpriseContext] = useState<{ tenantId: string; subject: string } | null>(null);
  const [scopeReady, setScopeReady] = useState(false);
  const [query, setQuery] = useState("");
  const [create, setCreate] = useState<CreatePreset | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [renameTarget, setRenameTarget] = useState<ProjectMeta | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<ProjectMeta | null>(null);

  useEffect(() => {
    let cancelled = false;
    const syncScope = async (status: CasdoorSessionView) => {
      if (cancelled) return;
      const tenantId = status.tenantContext.activeTenantId;
      const subject = status.identity?.subject;
      const context = status.status === "signed_in" && tenantId && subject ? { tenantId, subject } : null;
      setEnterpriseContext(context);
      setProjectScope(context ? `tenant:${tenantId}:subject:${subject}` : "local");
      if (context) await casdoorListResources("project").then(replaceEnterpriseProjects).catch(() => undefined);
      if (!cancelled) setScopeReady(true);
    };
    void (async () => {
      try {
        await syncScope(await casdoorStatus());
      } catch {
        if (!cancelled) {
          setEnterpriseContext(null);
          setProjectScope("local");
          setScopeReady(true);
        }
      }
    })();
    let unlisten: (() => void) | undefined;
    void listen<CasdoorSessionView>("casdoor://auth", (event) => {
      setScopeReady(false);
      void syncScope(event.payload).catch(() => {
        if (!cancelled) {
          setEnterpriseContext(null);
          setProjectScope("local");
          setScopeReady(true);
        }
      });
    }).then((dispose) => {
      if (cancelled) dispose();
      else unlisten = dispose;
    }).catch(() => undefined);
    return () => { cancelled = true; unlisten?.(); };
  }, [replaceEnterpriseProjects, setProjectScope]);

  useEffect(() => {
    if (activeProjectId) {
      setOpenId(activeProjectId);
      setActiveProjectId(null);
    }
  }, [activeProjectId, setActiveProjectId]);

  const filtered = projects.filter((p) =>
    p.name.toLowerCase().includes(query.toLowerCase()),
  );

  if (!scopeReady) {
    return (
      <div className="project-grid-empty" role="status" aria-busy="true">
        <Skeleton count={4} height={28} />
      </div>
    );
  }

  const openProject = projects.find((p) => p.id === openId) ?? null;
  if (openProject) {
    return (
      <ProjectDetailView
        project={openProject}
        onBack={() => setOpenId(null)}
        onToast={onToast}
        onStartConversation={onStartProjectConversation}
        modelId={modelId}
        autoModelMode={autoModelMode}
        models={models}
        onModelChange={onModelChange}
        onAutoModelModeChange={onAutoModelModeChange}
        onNavigate={onNavigate}
      />
    );
  }

  const handleRename = (p: ProjectMeta) => {

    setRenameTarget(p);
  };

  const performRename = async (p: ProjectMeta, nextName: string) => {
    try {
      if (p.enterpriseResourceId && p.enterpriseVersion) {
        const updated = await casdoorUpdateResource(p.enterpriseResourceId, { name: nextName, expectedVersion: p.enterpriseVersion });
        rename(p.id, nextName);
        useProjectsStore.getState().updateEnterpriseBinding(p.id, updated.id, updated.version);
      } else {
        rename(p.id, nextName);
      }
    } catch (error) {
      onToast?.(localize("collaboration.projects.renameFailed", "Rename failed: {0}", String(error).replace(/^Error:\s*/, "")));
    }
  };
  const handleDelete = async (p: ProjectMeta) => {
    if (await confirm(localize("collaboration.projects.confirmDeleteShort", "Delete project \"{0}\"?", p.name), { tone: "danger" })) {
      try {
        if (p.enterpriseResourceId && p.enterpriseVersion) await casdoorDeleteResource(p.enterpriseResourceId, p.enterpriseVersion);
        remove(p.id);
        onToast?.(localize("collaboration.projects.deleted", "Project deleted"));
      } catch (error) {
        onToast?.(localize("collaboration.projects.deleteFailed", "Delete failed: {0}", String(error).replace(/^Error:\s*/, "")));
      }
    }
  };

  return (
    <div className="project-page">
      <section className="project-hero">
        <div className="project-hero__text">
          <h1 className="project-hero__title">{localize("collaboration.projects.title", "Projects")}</h1>
          <p className="project-hero__subtitle">{localize("collaboration.projects.subtitle", "Collaborate across roles to build a super team")}</p>
          <button type="button" className="project-hero__create" onClick={() => setCreate({})}>
            <AddIcon size="sm" />
            <span>{localize("collaboration.projects.createNew", "New Project")}</span>
          </button>
        </div>
        <img className="project-hero__art" src={heroImg} alt={localize("collaboration.projects.heroAlt", "Team collaboration illustration")} draggable={false} />
      </section>

      <section className="project-section">
        <div className="project-section__head">
          <h3 className="project-section__title">{localize("collaboration.projects.myProjects", "My Projects")}</h3>
          <div className="project-search">
            <SearchIcon size="sm" className="project-search__icon" />
            <input
              type="text"
              className="project-search__input"
              placeholder={localize("collaboration.projects.searchPlaceholder", "Search projects")}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </div>
        </div>
        {filtered.length === 0 ? (
          <div className="project-grid-empty">
            {projects.length === 0
              ? localize("collaboration.projects.empty", "No projects yet. Click \"New Project\" or choose a template below.")
              : localize("collaboration.projects.noMatch", "No matching projects.")}
          </div>
        ) : (
          <div className="project-grid">
            {filtered.map((p) => (
              <ProjectCard
                key={p.id}
                project={p}
                onEnter={() => setOpenId(p.id)}
                onRename={() => handleRename(p)}
                onDelete={() => handleDelete(p)}
              />
            ))}
          </div>
        )}
      </section>

      <section className="project-section">
        <div className="project-section__head">
          <h3 className="project-section__title">{localize("collaboration.projects.createFromTemplate", "Create from Template")}</h3>
        </div>
        <div className="project-grid">
          {FROM_TEMPLATES.map((t) => (
            <button
              key={t.id}
              type="button"
              className="project-card2"
              onClick={() => setCreate({ templateId: t.id })}
            >
              <span className="project-card2__glyph">
                <ProjectGlyph />
              </span>
              <span className="project-card2__body">
                <span className="project-card2__name">{t.title}</span>
                <span className="project-card2__desc">{t.desc}</span>
              </span>
            </button>
          ))}
        </div>
      </section>

      {create && (
        <CreateProjectDialog
          preset={create}
          enterpriseContext={enterpriseContext}
          onCancel={() => setCreate(null)}
          onToast={onToast}
          onSelectWorkspace={onSelectWorkspace}
          onConfirm={(saved) => {
            setCreate(null);
            setOpenId(saved.id);
          }}
        />
      )}
      {renameTarget && (
        <ProjectInputDialog
          title={localize("collaboration.projects.renameTitle", "Rename Project")}
          label={localize("collaboration.projects.projectNameLabel", "Project Name")}
          initialValue={renameTarget.name}
          onCancel={() => setRenameTarget(null)}
          onConfirm={(name) => {
            const target = renameTarget;
            setRenameTarget(null);
            if (target && name !== target.name) void performRename(target, name);
          }}
        />
      )}
      {deleteTarget && (
        <ProjectConfirmDialog
          title={localize("collaboration.projects.deleteTitle", "Delete Project")}
          message={localize("collaboration.projects.confirmDeleteLong", "Delete project \"{0}\"? Local settings and records under this project will also be removed from NinIDE.", deleteTarget.name)}
          onCancel={() => setDeleteTarget(null)}
          onConfirm={() => {
            remove(deleteTarget.id);
            setDeleteTarget(null);
            onToast?.(localize("collaboration.projects.deleted", "Project deleted"));
          }}
        />
      )}
    </div>
  );
}

function ProjectCard({
  project, onEnter, onRename, onDelete,
}: {
  project: ProjectMeta;
  onEnter: () => void;
  onRename: () => void;
  onDelete: () => void;
}) {
  const [menuOpen, setMenuOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!menuOpen) return;
    const h = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setMenuOpen(false);
    };
    document.addEventListener("mousedown", h);
    return () => document.removeEventListener("mousedown", h);
  }, [menuOpen]);

  return (
    <div className="project-card2" ref={ref}>
      <button
        type="button"
        className="project-card2__main"
        onClick={onEnter}
      >
        <span className="project-card2__glyph"><ProjectGlyph /></span>
        <span className="project-card2__body">
          <span className="project-card2__name">{project.name}</span>
          <span className="project-card2__sub">{addedLabel(project.createdAt)}</span>
        </span>
      </button>
      <div className="project-card2__more-wrap">
        <button
          type="button"
          className="project-card2__more"
          aria-label={localize("collaboration.projects.moreActions", "More actions")}
          onClick={(e) => { e.stopPropagation(); setMenuOpen((v) => !v); }}
        >
          <MoreDotsIcon size="sm" />
        </button>
        {menuOpen && (
          <div
            className="project-card2__menu ninide-dropdown"
            role="presentation"
            data-placement="bottom"
            data-ready="true"
            onClick={(e) => e.stopPropagation()}
          >
            <button type="button" className="project-card2__menu-item" onClick={() => { setMenuOpen(false); onEnter(); }}>{localize("collaboration.projects.openProject", "Open Project")}</button>
            <button type="button" className="project-card2__menu-item" onClick={() => { setMenuOpen(false); onRename(); }}>{localize("collaboration.projects.rename", "Rename")}</button>
            <div className="project-card2__menu-sep" />
            <button type="button" className="project-card2__menu-item project-card2__menu-item--danger" onClick={() => { setMenuOpen(false); onDelete(); }}>{localize("collaboration.projects.delete", "Delete")}</button>
          </div>
        )}
      </div>
    </div>
  );
}

interface CreatePreset { templateId?: string }

function CreateProjectDialog({
  preset, enterpriseContext, onCancel, onToast, onSelectWorkspace, onConfirm,
}: {
  preset: CreatePreset;
  enterpriseContext: { tenantId: string; subject: string } | null;
  onCancel: () => void;
  onToast?: (msg: string) => void;
  onSelectWorkspace?: (cwd: string) => void;
  onConfirm: (saved: ProjectMeta) => void;
}) {
  const add = useProjectsStore((s) => s.add);
  const initial = preset.templateId ? getTemplate(preset.templateId) : undefined;
  const [name, setName] = useState("");
  const [projectCwd, setProjectCwd] = useState("");
  const [templateId, setTemplateId] = useState<string | undefined>(initial?.id);
  const [instructions, setInstructions] = useState(initial?.instructions ?? "");
  const [connectors, setConnectors] = useState<RefItem[]>(initial?.connectors ?? []);
  const [experts, setExperts] = useState<RefItem[]>(initial?.experts ?? []);
  const [skills, setSkills] = useState<RefItem[]>(initial?.skills ?? []);
  const [pickerFor, setPickerFor] = useState<null | "connectors" | "experts" | "skills">(null);
  const pickerOptions = useLiveProjectPickerOptions();
  const [tplOpen, setTplOpen] = useState(false);
  const [enterprise, setEnterprise] = useState(Boolean(enterpriseContext));
  const [encryptAtRest, setEncryptAtRest] = useState(false);
  const [busy, setBusy] = useState(false);
  const createIdempotencyKey = useRef(`project-create:${Date.now()}:${Math.random().toString(36).slice(2, 10)}`);
  const tplRef = useOutsideClose<HTMLDivElement>(tplOpen, () => setTplOpen(false));

  const applyTemplate = (id: string) => {
    const t = getTemplate(id);
    setTemplateId(id);
    setInstructions(t?.instructions ?? "");
    setConnectors(t?.connectors ?? []);
    setExperts(t?.experts ?? []);
    setSkills(t?.skills ?? []);
    setTplOpen(false);
  };

  const currentTpl = getTemplate(templateId);

  const setPicked = (k: typeof pickerFor, items: RefItem[]) => {
    if (k === "connectors") setConnectors(items);
    else if (k === "experts") setExperts(items);
    else if (k === "skills") setSkills(items);
    setPickerFor(null);
  };

  const submit = async () => {
    if (!name.trim()) return;
    setBusy(true);
    try {
      const resource = enterprise && enterpriseContext
        ? await casdoorCreateResource({
            type: "project",
            name: name.trim(),
            idempotencyKey: createIdempotencyKey.current,
            metadata: { ...(encryptAtRest ? { encryptedBy: "casdoor" } : {}), templateId: templateId ?? "custom", instructionLength: instructions.length },
          })
        : undefined;
      const trimmedCwd = projectCwd.trim() || undefined;
      const saved = add({
        name: name.trim(),
        ...(trimmedCwd ? { cwd: trimmedCwd } : {}),
        templateId,
        instructions: instructions.trim() || undefined,
        connectors,
        experts,
        skills,
        ...(resource ? { enterpriseResourceId: resource.id, enterpriseVersion: resource.version, tenantId: resource.tenantId } : {}),
      });
      if (trimmedCwd) {
        onSelectWorkspace?.(trimmedCwd);
      }
      onConfirm(saved);
    } catch (error) {
      onToast?.(localize("collaboration.projects.createFailed", "Create failed: {0}", String(error).replace(/^Error:\s*/, "")));
    } finally {
      setBusy(false);
    }
  };

  return (

    <div
      className="modal-overlay create-colleague-overlay"
      role="presentation"
      onClick={(e) => {
        if (e.target === e.currentTarget) onCancel();
      }}
      onKeyDown={(e) => {
        if (e.key === "Escape") onCancel();
      }}
    >
      <div className="create-colleague-dialog create-project-dialog" role="dialog" aria-modal="true" aria-label={localize("collaboration.projects.createNew", "New Project")}>
        <div className="create-colleague-header">
          <h3>{localize("collaboration.projects.createNew", "New Project")}</h3>
          <button type="button" className="create-colleague-close" onClick={onCancel} aria-label={localize("collaboration.common.close", "Close")}>×</button>
        </div>

        <div className="create-colleague-body">
          {enterpriseContext && (
            <label className="create-colleague-field" htmlFor="create-project-enterprise">
              <span className="create-colleague-label">{localize("collaboration.projects.scope", "Project Scope")}</span>
              <span className="settings-hint">{localize("collaboration.projects.tenant", "Tenant")}: {enterpriseContext.tenantId}</span>
              <span><input id="create-project-enterprise" type="checkbox" checked={enterprise} onChange={(event) => setEnterprise(event.target.checked)} /> {localize("collaboration.projects.createSharedEnterprise", "Create as enterprise shared project (governed by Casdoor permissions)")}</span>
            </label>
          )}
          <div className="create-colleague-field">
            <label className="create-colleague-label" htmlFor="create-project-name">{localize("collaboration.projects.projectNameLabel", "Project Name")}</label>
            <input
              id="create-project-name"
              type="text"
              className="create-colleague-input"
              value={name}
              maxLength={48}
              onChange={(e) => setName(e.target.value)}
              placeholder={localize("collaboration.projects.enterProjectName", "Enter project name")}
              autoFocus
            />
          </div>

          <div className="create-colleague-field">
            <div className="proj-field-head">
              <label className="create-colleague-label" htmlFor="create-project-folder">{localize("collaboration.projects.workspaceFolder", "Workspace Folder (Optional)")}</label>
              {projectCwd && (
                <button
                  type="button"
                  className="proj-tpl-select__btn"
                  onClick={() => setProjectCwd("")}
                >
                  {localize("collaboration.common.clear", "Clear")}
                </button>
              )}
              <button
                type="button"
                className="proj-tpl-select__btn"
                onClick={() => {
                  void openOne({ directory: true, title: localize("collaboration.projects.pickFolder", "Select Project Folder") })
                    .then((picked) => {
                      if (!picked || typeof picked !== "string") return;
                      setProjectCwd(picked);
                      if (!name.trim()) {
                        const base = picked.replace(/\\/g, "/").split("/").filter(Boolean).pop() ?? "";
                        if (base) setName(base.slice(0, 48));
                      }
                    })
                    .catch(() => undefined);
                }}
              >
                {localize("collaboration.projects.browseFolder", "Browse Folder")}
              </button>
            </div>
            <input
              id="create-project-folder"
              type="text"
              readOnly
              className="create-colleague-input"
              value={projectCwd}
              placeholder={localize("collaboration.projects.folderPlaceholder", "Link a local folder so chats group under this workspace")}
            />
          </div>

          <div className="create-colleague-field">
            <div className="proj-field-head">
              <label className="create-colleague-label" htmlFor="create-project-instructions">{localize("collaboration.projects.instructions", "Instructions")}</label>
              <div className="proj-tpl-select" ref={tplRef}>
                <button
                  type="button"
                  aria-label={localize("collaboration.projects.selectTemplate", "Select instruction template")}
                  className="proj-tpl-select__btn"
                  onClick={() => setTplOpen((v) => !v)}
                >
                  {currentTpl && currentTpl.id !== "custom" ? currentTpl.title : localize("collaboration.projects.selectTemplateShort", "Select Template")}
                  <ChevronDownIcon size="sm" />
                </button>
                {tplOpen && (
                  <div
                    className="proj-tpl-select__menu ninide-dropdown"
                    data-placement="bottom"
                    data-ready="true"
                  >
                    {TEMPLATE_OPTIONS.map((t) => (
                      <button
                        key={t.id}
                        type="button"
                        className={`proj-tpl-select__item${t.id === templateId ? " proj-tpl-select__item--on" : ""}`}
                        onClick={() => applyTemplate(t.id)}
                      >
                        {t.title}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>
            <textarea
              id="create-project-instructions"
              className="create-colleague-textarea"
              value={instructions}
              onChange={(e) => setInstructions(e.target.value)}
              rows={5}
              placeholder={localize("collaboration.projects.instructionsPlaceholder", "Provide background context and guidelines so NinIDE responds accurately to your project goals, conventions, style, and output constraints.")}
            />
          </div>

          <ConfigRow label={localize("collaboration.projects.connectors", "Connectors")} items={connectors} onAdd={() => setPickerFor("connectors")} onRemove={(id) => setConnectors((p) => p.filter((x) => x.id !== id))} />
          <ConfigRow label={localize("collaboration.projects.experts", "Experts")} items={experts} onAdd={() => setPickerFor("experts")} onRemove={(id) => setExperts((p) => p.filter((x) => x.id !== id))} />
          <ConfigRow label={localize("collaboration.projects.skills", "Skills")} items={skills} onAdd={() => setPickerFor("skills")} onRemove={(id) => setSkills((p) => p.filter((x) => x.id !== id))} />
        </div>

        <label className="create-colleague-field create-colleague-field--inline" data-testid="casdoor-encrypt-toggle">
          <input type="checkbox" checked={encryptAtRest} onChange={(e) => setEncryptAtRest(e.target.checked)} />
          <span>{localize("collaboration.projects.encryptAtRest", "Encrypted storage (requires Gateway RESOURCE_GATEWAY_CASDOOR_PUBLIC_KEY; encrypts string fields at rest using the Casdoor public key so only the private key holder can decrypt)")}</span>
        </label>

        <div className="create-colleague-footer create-project-footer">
          <span className="proj-version-note">{localize("collaboration.projects.templateOverwriteHint", "Switching templates will overwrite current edits")}</span>
          <button className="btn btn--ghost" onClick={onCancel}>{localize("collaboration.common.cancel", "Cancel")}</button>
          <button className="btn btn--primary" onClick={() => void submit()} disabled={!name.trim() || busy}>{busy ? localize("collaboration.projects.creating", "Creating…") : localize("collaboration.common.confirm", "Confirm")}</button>
        </div>
      </div>

      {pickerFor && (
        <RefPickerDialog
          title={pickerFor === "connectors" ? localize("collaboration.projects.connectors", "Connectors") : pickerFor === "experts" ? localize("collaboration.projects.experts", "Experts") : localize("collaboration.projects.skills", "Skills")}
          options={pickerOptions[pickerFor]}
          selected={pickerFor === "connectors" ? connectors : pickerFor === "experts" ? experts : skills}
          onCancel={() => setPickerFor(null)}
          onConfirm={(items) => setPicked(pickerFor, items)}
        />
      )}
    </div>
  );
}

function ProjectGlyph() {
  return (
    <svg viewBox="0 0 24 24" width="20" height="20" fill="none" aria-hidden="true">
      <circle cx="6" cy="7" r="2.2" stroke="currentColor" strokeWidth="1.6" />
      <circle cx="18" cy="7" r="2.2" stroke="currentColor" strokeWidth="1.6" />
      <circle cx="12" cy="17.5" r="2.2" stroke="currentColor" strokeWidth="1.6" />
      <path d="M7.7 8.4 10.5 15.6M16.3 8.4 13.5 15.6M8 7h8" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
    </svg>
  );
}

function addedLabel(iso: string): string {
  const t = new Date(iso).getTime();
  if (Number.isNaN(t)) return "";
  const days = Math.floor((Date.now() - t) / 86_400_000);
  if (days <= 0) return localize("collaboration.projects.addedToday", "Added today");
  return localize("collaboration.projects.addedDaysAgo", "Added {0}d ago", days);
}
