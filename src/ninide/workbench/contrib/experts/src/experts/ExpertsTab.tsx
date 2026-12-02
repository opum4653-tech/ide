/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useCallback, useEffect, useMemo, useState } from "react";
import { confirm, openOne } from "@ninide/platform/electron-api";
import {
  SearchIcon, MyExpertIcon, ChevronLeftIcon, DeleteIcon, SparklesIcon,
  FolderOpenIcon, RefreshCwIcon,
} from "@ninide/ui-primitives/icons";
import { Skeleton } from "@ninide/ui-primitives";
import {
  agentsDelete, agentsList, agentsSave, agentsTemplate, expertsDefaultRoot, expertsLoad, expertsReadAgentPrompt, expertsLinkAgents,
  workbuddyImportConfirm, workbuddyImportPreview,
} from "@ninide/ui-contract/pi-client";
import { useAgentPaths } from "@ninide/ui-shared/use-agent-paths";
import type { AgentEntry, ExpertCatalog, ExpertItem, FeaturedScene, WorkBuddyImportPreview } from "@ninide/shared-types";
import { FEATURED_SCENES } from "../data/featuredScenes";
import { Chip, SegmentTabs } from "../shared/components/ui";
import { ThumbImg } from "../shared/components/ThumbImg";
import { ExpertCard } from "./ExpertCard";
import { ExpertDetailModal } from "./ExpertDetailModal";
import { FeaturedScenes } from "./FeaturedScenes";
import { MyExpertsEmpty } from "./MyExpertsEmpty";
import { usePendingExpertStore } from "@ninide/ui-state/pending-expert-store";
import { englishIdentifier, englishText } from "../shared/controller/englishText";

type ListTab = "expert" | "team";
type Sort = "popular" | "newest";
const OPC_ID = "00-OPC";
const LS_ROOT = "expertsRoot";
 
const LABEL_OVERRIDE: Record<string, string> = { "13-TencentZone": "Tencent experts" };

interface Props {
  pills: React.ReactNode;
   
  onGoHome?: () => void;
  onToast?: (message: string) => void;
}

export function ExpertsTab({ pills, onGoHome, onToast }: Props) {
  const [view, setView] = useState<"center" | "my">("center");
  const [listTab, setListTab] = useState<ListTab>("expert");
  const [sort, setSort] = useState<Sort>("popular");
  const [cat, setCat] = useState<string | null>(null);
  const [search, setSearch] = useState("");
   
  const [modalExpert, setModalExpert] = useState<ExpertItem | null>(null);
  const setPendingExpert = usePendingExpertStore((s) => s.set);

  const agentPaths = useAgentPaths();

  const [root, setRoot] = useState<string>(() => {
    try { return localStorage.getItem(LS_ROOT) || ""; } catch { return ""; }
  });
  const [catalog, setCatalog] = useState<ExpertCatalog | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [needPick, setNeedPick] = useState(false);

  const [locals, setLocals] = useState<AgentEntry[]>([]);
  const [localsLoading, setLocalsLoading] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);
  const [createBusy, setCreateBusy] = useState(false);
  const [createError, setCreateError] = useState("");
  const [importOpen, setImportOpen] = useState(false);
  const [importBusy, setImportBusy] = useState(false);
  const [importError, setImportError] = useState("");
  const [importSource, setImportSource] = useState("");
  const [importPlugin, setImportPlugin] = useState("");
  const [importPreview, setImportPreview] = useState<WorkBuddyImportPreview | null>(null);

  const persist = (r: string) => { try { localStorage.setItem(LS_ROOT, r); } catch {   } };

  const loadCatalog = useCallback(async (r: string) => {
    setLoading(true); setError(""); setNeedPick(false);
    try {
      const c = await expertsLoad(r);
      setCatalog(c);
      setRoot(c.root || r);
      persist(c.root || r);
    } catch (e) {
      setError(String(e).replace(/^Error:\s*/, ""));
      setCatalog(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let disposed = false;
    (async () => {
      if (root) { loadCatalog(root); return; }
      try {
        const d = await expertsDefaultRoot();
        if (disposed) return;
        if (d) loadCatalog(d);
        else setNeedPick(true);
      } catch {
        if (!disposed) setNeedPick(true);
      }
    })();
    return () => { disposed = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const reloadLocals = useCallback(async () => {
    setLocalsLoading(true);
    try { setLocals(await agentsList()); }
    catch (e) { onToast?.(`Could not load your experts: ${String(e).replace(/^Error:\s*/, "")}`); }
    finally { setLocalsLoading(false); }
  }, [onToast]);
  useEffect(() => { if (view === "my") reloadLocals(); }, [view, reloadLocals]);

  const expertById = useMemo(
    () => new Map((catalog?.experts ?? []).map((e) => [e.id, e])),
    [catalog],
  );

  const scenes = useMemo<FeaturedScene[]>(() => {
    const fromCatalog = (catalog?.featuredScenes ?? []).map((s) => ({
      id: s.id,
      zh: s.zh,
      expertIds: s.expertIds,
      imageLocal: s.imageLocal,
      image: s.imageUrl,
    } as FeaturedScene));
    const pool = fromCatalog.length > 0 ? fromCatalog : FEATURED_SCENES;
    return pool.filter((s) => s.expertIds.some((id) => expertById.has(id)));
  }, [catalog, expertById]);

  const byType = useMemo(
    () => (catalog?.experts ?? []).filter((e) => {
       
      const targetType = listTab === "expert" ? "agent" : "team";
      return e.type === targetType;
    }),
    [catalog, listTab],
  );

  const chips = useMemo(() => {
    const present = new Set(byType.map((e) => e.cat));
    const opc = byType.some((e) => e.opc);
    const out: { id: string | null; label: string }[] = [{ id: null, label: "All" }];
    if (opc) out.push({ id: OPC_ID, label: "One-person company" });
    for (const c of catalog?.categories ?? []) {
      if (present.has(c.id)) {
        out.push({ id: c.id, label: LABEL_OVERRIDE[c.id] || englishText(c.zh, englishIdentifier(c.id, "Other")) });
      }
    }
    return out;
  }, [byType, catalog]);

  const visible = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = byType.filter((e) => {
      if (cat === OPC_ID) return !!e.opc;
      if (cat && e.cat !== cat) return false;
      if (!q) return true;
      return (
        (e.title || "").toLowerCase().includes(q) ||
        (e.name || "").toLowerCase().includes(q) ||
        (e.desc || "").toLowerCase().includes(q) ||
        e.tags.some((t) => t.toLowerCase().includes(q))
      );
    });
    return [...list].sort((a, b) => {
      if (sort === "newest") return (b.updated || "").localeCompare(a.updated || "");
      const ap = a.pos ?? Number.MAX_SAFE_INTEGER;
      const bp = b.pos ?? Number.MAX_SAFE_INTEGER;
      return ap - bp;
    });
  }, [byType, cat, search, sort]);

  const chooseDir = useCallback(async () => {
    try {
      const pick = await openOne({
        directory: true, multiple: false, title: "Choose an experts directory",
         
        defaultPath: root || agentPaths.experts || undefined,
      });
      if (!pick) return;
      await loadCatalog(pick);
      if (!error) onToast?.(`Experts directory changed to ${pick}`);
    } catch {   }
  }, [root, loadCatalog, onToast, error, agentPaths.experts]);

  const handleCreate = () => {
    setCreateError("");
    setCreateOpen(true);
  };

  const handleImportPreview = useCallback(async () => {
    const source = importSource.trim();
    const plugin = importPlugin.trim();
    if (!source || !plugin) { setImportError("Source directory and plugin ID are required."); return; }
    setImportBusy(true); setImportError("");
    try { setImportPreview(await workbuddyImportPreview(source, plugin)); }
    catch (e) { setImportError(String(e).replace(/^Error:\s*/, "")); }
    finally { setImportBusy(false); }
  }, [importPlugin, importSource]);

  const handleImportConfirm = useCallback(async () => {
    if (!importPreview) return;
    setImportBusy(true); setImportError("");
    try {
      const result = await workbuddyImportConfirm(importPreview.previewToken);
      setImportOpen(false); setImportPreview(null);
      await loadCatalog(result.expertRoot);
      onToast?.("WorkBuddy experts imported. Select a card to start a conversation.");
    } catch (e) { setImportError(String(e).replace(/^Error:\s*/, "")); }
    finally { setImportBusy(false); }
  }, [importPreview, loadCatalog, onToast]);

  const openImport = useCallback(async () => {
    setImportError(""); setImportPreview(null);
    try {
      const pick = await openOne({ directory: true, multiple: false, title: "Choose WorkBuddy configuration directory", defaultPath: importSource || "~/.workbuddy" });
      if (pick) { setImportSource(pick); setImportOpen(true); }
    } catch {   }
  }, [importSource]);

  const handleCreateSave = useCallback(async (draft: { name: string; description: string; prompt: string }) => {
    const name = draft.name.trim();
    const description = draft.description.trim();
    const prompt = draft.prompt.trim();
    if (!name || !prompt) {
      setCreateError("Name and system prompt are required.");
      return;
    }
    setCreateBusy(true);
    setCreateError("");
    try {
      const raw = await agentsTemplate(name, description || name, prompt);
      const saved = await agentsSave(name, raw);
      setCreateOpen(false);
      onToast?.(`Created expert "${saved.name}"`);
      await reloadLocals();
    } catch (e) {
      setCreateError(String(e).replace(/^Error:\s*/, ""));
    } finally {
      setCreateBusy(false);
    }
  }, [onToast, reloadLocals]);

  const handleDeleteLocal = useCallback(async (a: AgentEntry) => {
    if (!await confirm(`Delete expert "${a.name}"?`, { tone: "danger" })) return;
    try { await agentsDelete(a.path); onToast?.("Expert deleted"); reloadLocals(); }
    catch (e) { onToast?.(`Could not delete expert: ${String(e).replace(/^Error:\s*/, "")}`); }
  }, [onToast, reloadLocals]);

  const handleSummonFromModal = useCallback(async (expert: ExpertItem, promptOverride?: string) => {
    setModalExpert(null);

    let fullPrompt = "";
    if (expert.plugin && expert.agentName && root) {
      try {
        const raw = await expertsReadAgentPrompt(root, expert.plugin, expert.agentName);
         
        const trimmed = raw.trimStart();
        if (trimmed.startsWith("---")) {
          const afterOpen = trimmed.indexOf("\n");
          if (afterOpen !== -1) {
            const rest = trimmed.slice(afterOpen + 1);
            const closeMatch = rest.match(/\n---\s*(\n|$)/);
            if (closeMatch && closeMatch.index !== undefined) {
               
              fullPrompt = rest.slice(closeMatch.index + closeMatch[0].length).trim();
            } else {
              fullPrompt = raw.trim();
            }
          } else {
            fullPrompt = raw.trim();
          }
        } else {
          fullPrompt = raw.trim();
        }
      } catch {   }
    }

    if (expert.type === "team" && expert.plugin && root) {
      try {
        const linked = await expertsLinkAgents(root, expert.plugin);
        onToast?.(`Expert team ready: linked ${linked} members`);
      } catch (e) {
        onToast?.(`Could not link expert team members: ${String(e).replace(/^Error:\s*/, "")}`);
      }
    }

    const name = expert.title || expert.name;
    setPendingExpert({
      name,
      prompt: fullPrompt,
      description: expert.desc || name,
      quickPrompt: promptOverride || expert.init || undefined,
      expertId: expert.id,
      source: "marketplace",
      avatarLocal: expert.avatarLocal,
    });

    onGoHome?.();
  }, [root, setPendingExpert, onGoHome]);

  const handleUseLocal = useCallback((a: AgentEntry) => {
     
    let body = a.raw || a.description || "";
    const trimmed = body.trimStart();
    if (trimmed.startsWith("---")) {
      const afterOpen = trimmed.indexOf("\n");
      if (afterOpen !== -1) {
        const rest = trimmed.slice(afterOpen + 1);
        const closeMatch = rest.match(/\n---\s*(\n|$)/);
        if (closeMatch && closeMatch.index !== undefined) {
          body = rest.slice(closeMatch.index + closeMatch[0].length).trim();
        }
      }
    }
    setPendingExpert({
      name: a.name,
      prompt: body,
      description: a.description || a.name,
      expertId: a.name,
      source: "local",
    });
    onGoHome?.();
  }, [setPendingExpert, onGoHome]);

  if (needPick && !catalog) {
    return (
      <div className="um-page">
        <header className="um-topbar"><div className="um-topbar-left">{pills}</div></header>
        <div className="um-scroll">
          <div className="ec-page-split" data-testid="experts-page-split">
            <div className="ec-page-main">
              <div className="ec-empty">
                <FolderOpenIcon size="xl" className="ec-empty-icon" />
                <p>No experts directory was found</p>
                <p className="ec-empty-hint">
                  Choose a WorkBuddy directory containing <code>_meta/_expert_center.json</code>.
                </p>
                <button type="button" className="um-btn um-btn--primary" onClick={chooseDir}>
                  <FolderOpenIcon size="sm" /><span>Choose directory</span>
                </button>
                <button type="button" className="um-btn um-btn--primary" onClick={openImport}>
                  <FolderOpenIcon size="sm" /><span>Import WorkBuddy team</span>
                </button>
                <button type="button" className="um-btn" onClick={handleCreate}>Create expert</button>
              </div>
            </div>
          </div>
        </div>
        {createOpen && (
          <ExpertCreateDialog
            busy={createBusy}
            error={createError}
            onCancel={() => !createBusy && setCreateOpen(false)}
            onSave={handleCreateSave}
          />
        )}
        {importOpen && (
          <WorkBuddyImportDialog
            busy={importBusy}
            error={importError}
            plugin={importPlugin}
            preview={importPreview}
            source={importSource}
            onCancel={() => !importBusy && (setImportOpen(false), setImportPreview(null))}
            onChangePlugin={setImportPlugin}
            onPreview={handleImportPreview}
            onConfirm={handleImportConfirm}
          />
        )}
      </div>
    );
  }

  if (view === "my") {
    return (
      <div className="um-page">
        <header className="um-topbar">
          <div className="um-topbar-left">
            <button type="button" className="um-back" onClick={() => setView("center")}>
              <ChevronLeftIcon size="sm" /><span>All experts</span>
            </button>
          </div>
        </header>
        <div className="um-scroll">
          {localsLoading ? (
            <div className="ec-my-grid" aria-busy="true">
              {Array.from({ length: 6 }, (_, index) => (
                <Skeleton key={index} height={120} borderRadius={14} />
              ))}
            </div>
          ) : locals.length === 0 ? (
            <MyExpertsEmpty onCreate={handleCreate} />
          ) : (
            <div className="ec-my-grid">
              {locals.map((a) => (
                <article key={a.path} className="ec-my-card">
                  <div className="ec-card-head">
                    <ThumbImg name={a.name} size={44} shape="square" />
                    <div className="ec-card-titles">
                          <div className="ec-card-title">{englishText(a.name, englishIdentifier(a.name, "Expert"))}</div>
                          <div className="ec-card-sub">{a.scope === "user" ? "User" : "Workspace"}</div>
                    </div>
                  </div>
                  <p className="ec-card-desc">{englishText(a.description, "Description is not available in English.")}</p>
                  <div className="ec-my-card-foot">
                    <button type="button" className="ec-card-tag ec-card-tag--btn"
                      onClick={() => handleUseLocal(a)}>Open</button>
                    <button type="button" className="ec-my-del" title="Delete"
                      onClick={() => handleDeleteLocal(a)}><DeleteIcon size="sm" /></button>
                  </div>
                </article>
              ))}
              <button type="button" className="ec-create-tile" onClick={handleCreate}>
                <span className="ec-create-plus">+</span><span>Create expert</span>
              </button>
            </div>
          )}
        </div>
        {createOpen && (
          <ExpertCreateDialog
            busy={createBusy}
            error={createError}
            onCancel={() => !createBusy && setCreateOpen(false)}
            onSave={handleCreateSave}
          />
        )}
      </div>
    );
  }

  return (
    <div className="um-page">
      <header className="um-topbar">
        <div className="um-topbar-left">{pills}</div>
        <div className="um-topbar-right">
          <div className="um-search">
            <SearchIcon size="sm" className="um-search-icon" />
            <input className="um-search-input" value={search} placeholder="Search experts"
              onChange={(e) => setSearch(e.target.value)} />
          </div>
          <button type="button" className="um-btn um-btn--grey" onClick={() => setView("my")}>
            <MyExpertIcon size="sm" /><span>My experts</span>
          </button>
        </div>
      </header>

      <div className="um-scroll">
        <div className="ec-source-bar">
          <button type="button" className="ec-source-btn" onClick={chooseDir} title="Change source directory">
            <FolderOpenIcon size="sm" /><span>Choose directory</span>
          </button>
            <button type="button" className="ec-source-btn" onClick={() => root && loadCatalog(root)}
            disabled={loading} title="Refresh">
            <RefreshCwIcon size="sm" />
          </button>
          <button type="button" className="ec-source-btn" onClick={openImport} title="Import WorkBuddy team">Import WorkBuddy</button>
        </div>

        {error && (
          <div className="ec-error">
            Could not load experts: {error}
            <button type="button" className="ec-source-btn" onClick={chooseDir}>Choose directory</button>
          </div>
        )}

        {null}
        <div className="ec-page-split" data-testid="experts-page-split">
          <div className="ec-page-main">
            {!catalog && loading && (
              <div className="ec-grid" aria-busy="true">
                {Array.from({ length: 6 }, (_, index) => (
                  <Skeleton key={index} height={180} borderRadius={14} />
                ))}
              </div>
            )}
            {catalog && (
              <>
                <FeaturedScenes scenes={scenes} expertById={expertById} root={root} onSummon={(e) => setModalExpert(e)} />

                <div className="ec-list-head">
                  <SegmentTabs<ListTab>
                    className="ec-list-tabs"
                    items={[{ key: "expert", label: "Experts" }, { key: "team", label: "Teams" }]}
                    value={listTab}
                    onChange={(k) => { setListTab(k); setCat(null); }}
                  />
                  <SegmentTabs<Sort>
                    className="ec-sort"
                    items={[{ key: "popular", label: "Featured" }, { key: "newest", label: "Newest" }]}
                    value={sort}
                    onChange={setSort}
                  />
                </div>

                <div className="ec-chips">
                  {chips.map((c) => (
                    <Chip key={c.id ?? "all"} label={c.label}
                      active={cat === c.id} onClick={() => setCat(c.id)} />
                  ))}
                </div>

                {visible.length === 0 ? (
                  <div className="ec-empty">
                    <SparklesIcon size="xl" className="ec-empty-icon" />
                    <p>{search ? `No experts match "${search}"` : "No experts in this category"}</p>
                  </div>
                ) : (
                  <div className="ec-grid" data-testid="experts-grid">
                    {visible.map((e) => (
                      <ExpertCard key={e.id} expert={e} root={root} onSummon={() => setModalExpert(e)} />
                    ))}
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      </div>

      {null}
      {modalExpert && (
        <ExpertDetailModal
          expert={modalExpert}
          root={root}
          onClose={() => setModalExpert(null)}
          onSummon={handleSummonFromModal}
        />
      )}
      {createOpen && (
        <ExpertCreateDialog
          busy={createBusy}
          error={createError}
          onCancel={() => !createBusy && setCreateOpen(false)}
          onSave={handleCreateSave}
        />
      )}
      {importOpen && (
        <WorkBuddyImportDialog
          busy={importBusy}
          error={importError}
          plugin={importPlugin}
          preview={importPreview}
          source={importSource}
          onCancel={() => !importBusy && (setImportOpen(false), setImportPreview(null))}
          onChangePlugin={setImportPlugin}
          onPreview={handleImportPreview}
          onConfirm={handleImportConfirm}
        />
      )}
    </div>
  );
}

function WorkBuddyImportDialog({
  busy, error, plugin, preview, source, onCancel, onChangePlugin, onPreview, onConfirm,
}: {
  busy: boolean;
  error: string;
  plugin: string;
  preview: WorkBuddyImportPreview | null;
  source: string;
  onCancel: () => void;
  onChangePlugin: (value: string) => void;
  onPreview: () => void;
  onConfirm: () => void;
}) {
  return (
    <div className="ec-create-overlay" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onCancel(); }}>
      <div className="ec-create-dialog" role="dialog" aria-modal="true" aria-label="Import WorkBuddy team">
        <div className="ec-create-header"><h2>Import WorkBuddy team</h2><button type="button" className="ec-create-close" onClick={onCancel} disabled={busy} aria-label="Close">×</button></div>
        <p className="ec-card-desc">Only local prompts, skills, avatars, and sanitized manifests are imported. Tokens are not migrated and experts are not activated automatically.</p>
        <label className="ec-create-field">Source directory<input value={source} readOnly /></label>
        <label className="ec-create-field">Plugin ID<input value={plugin} onChange={(event) => onChangePlugin(event.target.value)} placeholder="For example: citongshuopro" disabled={busy || !!preview} /></label>
        {preview && (
          <div className="ec-card-desc">
            <strong>{preview.pluginId}</strong> · {preview.versionName} · {preview.team ? "Team" : "Expert"} · {preview.disposition}
            <br />Members: {preview.members.map((member) => member.agentId).join(", ") || "None"}
            <br />Skills: {preview.skills.join(", ") || "None"}
            {preview.warnings.length > 0 && <><br />Warnings: {preview.warnings.filter((warning) => !/[\u3400-\u9fff]/.test(warning)).join("; ")}</>}
            {preview.errors.length > 0 && <><br /><span className="ec-create-error">Import blocked: {preview.errors.filter((issue) => !/[\u3400-\u9fff]/.test(issue)).join("; ")}</span></>}
          </div>
        )}
        {error && <p className="ec-create-error" role="alert">{error}</p>}
        <div className="ec-create-actions">
          <button type="button" className="ec-create-secondary" onClick={onCancel} disabled={busy}>Cancel</button>
          {!preview ? <button type="button" className="ec-create-primary" onClick={onPreview} disabled={busy}>{busy ? "Checking…" : "Preview import"}</button> : <button type="button" className="ec-create-primary" onClick={onConfirm} disabled={busy || preview.errors.length > 0 || preview.disposition === "blocked"}>{busy ? "Importing…" : "Confirm import"}</button>}
        </div>
      </div>
    </div>
  );
}

function ExpertCreateDialog({
  busy,
  error,
  onCancel,
  onSave,
}: {
  busy: boolean;
  error: string;
  onCancel: () => void;
  onSave: (draft: { name: string; description: string; prompt: string }) => void;
}) {
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [prompt, setPrompt] = useState("");
  return (
    <div className="ec-create-overlay" role="presentation" onMouseDown={(event) => {
      if (event.target === event.currentTarget) onCancel();
    }}>
      <form className="ec-create-dialog" role="dialog" aria-modal="true" aria-label="Create expert" onSubmit={(event) => {
        event.preventDefault();
        onSave({ name, description, prompt });
      }}>
        <div className="ec-create-header">
          <h2>Create expert</h2>
          <button type="button" className="ec-create-close" onClick={onCancel} disabled={busy} aria-label="Close">×</button>
        </div>
        <label className="ec-create-field">Name<input value={name} onChange={(event) => setName(event.target.value)} placeholder="For example: Product research expert" autoFocus disabled={busy} /></label>
        <label className="ec-create-field">Description<input value={description} onChange={(event) => setDescription(event.target.value)} placeholder="Describe this expert in one sentence" disabled={busy} /></label>
        <label className="ec-create-field">System prompt<textarea value={prompt} onChange={(event) => setPrompt(event.target.value)} placeholder="Define the expert's role, approach, and output" rows={8} disabled={busy} /></label>
        {error && <p className="ec-create-error" role="alert">{error}</p>}
        <div className="ec-create-actions">
          <button type="button" className="ec-create-secondary" onClick={onCancel} disabled={busy}>Cancel</button>
          <button type="submit" className="ec-create-primary" disabled={busy}>{busy ? "Saving…" : "Create expert"}</button>
        </div>
      </form>
    </div>
  );
}
