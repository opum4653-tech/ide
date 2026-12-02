/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useCallback, useEffect, useMemo, useState } from "react";
import { confirm, openOne } from "@ninide/platform/electron-api";
import {
  SearchIcon, InstalledSkillIcon, AddCircleIcon, RefreshCwIcon,
  PuzzlePieceIcon, DeleteIcon, FolderOpenIcon, ChevronLeftIcon, SparklesIcon,
} from "@ninide/ui-primitives/icons";
import { Skeleton } from "@ninide/ui-primitives";
import {
  skillsList, skillsRemove, skillsToggle,
  skillsCatalogDefaultRoot, skillsCatalogLoad,
} from "@ninide/ui-contract/pi-client";
import { useAgentPaths } from "@ninide/ui-shared/use-agent-paths";
import type { SkillCatalog, SkillItem, SkillInfo } from "@ninide/shared-types";
import { Chip } from "../shared/components/ui";
import { SkillCatalogCard } from "./SkillCatalogCard";
import { SkillDetailModal } from "./SkillDetailModal";
import { ImportSkillModal } from "./ImportSkillModal";
import { englishIdentifier, englishText } from "../shared/controller/englishText";

const LS_ROOT = "skillsCatalogRoot";
const FEATURED_WINDOW = 8;

interface Props {
  pills: React.ReactNode;
  onToast?: (m: string) => void;
}

export function SkillsTab({ pills, onToast }: Props) {

  const agentPaths = useAgentPaths();
   
  const [root, setRoot] = useState<string>(() => {
    try { return localStorage.getItem(LS_ROOT) || ""; } catch { return ""; }
  });
  const [catalog, setCatalog] = useState<SkillCatalog | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [needPick, setNeedPick] = useState(false);

  const [view, setView] = useState<"center" | "installed">("center");
  const [cat, setCat] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [modalSkill, setModalSkill] = useState<SkillItem | null>(null);
  const [importOpen, setImportOpen] = useState(false);

  const [locals, setLocals] = useState<SkillInfo[]>([]);
  const [localsLoading, setLocalsLoading] = useState(false);

  const persist = (r: string) => { try { localStorage.setItem(LS_ROOT, r); } catch {   } };

  const loadCatalog = useCallback(async (r: string) => {
    setLoading(true); setError(""); setNeedPick(false);
    try {
      const c = await skillsCatalogLoad(r);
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
        const d = await skillsCatalogDefaultRoot();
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

  const reloadLocals = useCallback(async (silent = false) => {
    setLocalsLoading(true);
    try { setLocals(await skillsList()); }
    catch (e) {

      if (!silent) onToast?.(`Could not load skills: ${String(e).replace(/^Error:\s*/, "")}`);
    }
    finally { setLocalsLoading(false); }
  }, [onToast]);
   
  useEffect(() => { reloadLocals(true); }, [reloadLocals]);
   
  useEffect(() => { if (view === "installed") reloadLocals(false); }, [view, reloadLocals]);

  const installedNames = useMemo(
    () => new Set(locals.map((s) => (s.displayName || s.name).toLowerCase())),
    [locals],
  );

  const featured = useMemo(
    () => (catalog?.skills ?? []).filter((s) => s.featured),
    [catalog],
  );

  const chips = useMemo(() => {
    const present = new Set((catalog?.skills ?? []).map((s) => s.cat));
    const out: { id: string | null; label: string }[] = [{ id: null, label: "All" }];
    for (const c of catalog?.categories ?? []) {
      if (present.has(c.id)) out.push({ id: c.id, label: englishText(c.zh, englishIdentifier(c.id, "Other")) });
    }
    return out;
  }, [catalog]);

  const visible = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (catalog?.skills ?? []).filter((s) => {
      if (cat && s.cat !== cat) return false;
      if (!q) return true;
      return (
        s.name.toLowerCase().includes(q) ||
        s.desc.toLowerCase().includes(q) ||
        (s.descEn ?? "").toLowerCase().includes(q)
      );
    });
  }, [catalog, cat, search]);

  const chooseDir = useCallback(async () => {
    try {
      const pick = await openOne({
        directory: true, multiple: false, title: "Choose skills directory",
        defaultPath: root || agentPaths.agents || undefined,
      });
      if (!pick) return;
      await loadCatalog(pick);
      if (!error) onToast?.(`Skills directory changed to ${pick}`);
    } catch {   }
  }, [root, loadCatalog, onToast, error, agentPaths.agents]);

  const handleAdd = (skill: SkillItem) => setModalSkill(skill);

  const handleToggle = useCallback(async (s: SkillInfo, enabled: boolean) => {
    try { await skillsToggle(s.name, enabled); reloadLocals(); }
    catch (e) { onToast?.(`Could not update skill status: ${String(e).replace(/^Error:\s*/, "")}`); }
  }, [onToast, reloadLocals]);

  const handleRemove = useCallback(async (s: SkillInfo) => {
    if (!s.path) { onToast?.("Built-in skills cannot be removed."); return; }
    if (!await confirm(`Remove skill "${s.displayName || s.name}"?`, { tone: "danger" })) return;
    try { await skillsRemove(s.path); onToast?.("Skill removed"); reloadLocals(); }
    catch (e) { onToast?.(`Could not remove skill: ${String(e).replace(/^Error:\s*/, "")}`); }
  }, [onToast, reloadLocals]);

  if (needPick && !catalog && view === "center") {
    return (
      <div className="um-page">
        <header className="um-topbar"><div className="um-topbar-left">{pills}</div></header>
        <div className="um-scroll">
          <div className="ec-empty">
            <FolderOpenIcon size="xl" className="ec-empty-icon" />
            <p>No skills directory was found</p>
            <p className="ec-empty-hint">Choose a data root containing skill folders (<code>&lt;plugin&gt;/skills/*/SKILL.md</code>).</p>
            <button type="button" className="um-btn um-btn--primary" onClick={chooseDir}>
              <FolderOpenIcon size="sm" /><span>Choose directory</span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (view === "installed") {
    return (
      <div className="um-page">
        <header className="um-topbar">
          <div className="um-topbar-left">
            <button type="button" className="um-back" onClick={() => setView("center")}>
              <ChevronLeftIcon size="sm" /><span>Skills</span>
            </button>
          </div>
          <div className="um-topbar-right">
            <button type="button" className="um-btn um-btn--grey" onClick={() => setImportOpen(true)}>
              <AddCircleIcon size="sm" /><span>Add skill</span>
            </button>
          </div>
        </header>
        <div className="um-scroll">
          {localsLoading ? (
            <div className="sk-installed" aria-busy="true">
              <div className="sk-inst-list">
                {Array.from({ length: 5 }, (_, index) => (
                  <Skeleton key={index} height={48} borderRadius={12} />
                ))}
              </div>
            </div>
          ) : locals.length === 0 ? (
            <div className="ec-empty">
              <PuzzlePieceIcon size="xl" className="ec-empty-icon" />
              <p>No skills installed</p>
              <p className="ec-empty-hint">Select “Add skill” or import one from the marketplace.</p>
            </div>
          ) : (
            <div className="sk-inst-list">
              {locals.map((s) => (
                <div key={s.name + (s.path ?? "")} className="sk-inst-row">
                  <div className="sk-card-head" style={{ flex: 1 }}>
                    <PuzzlePieceIcon size="md" className="sk-inst-icon" />
                    <div className="sk-inst-info">
                      <div className="sk-card-name">{englishText(s.displayName || s.name, englishIdentifier(s.name, "Skill"))}</div>
                      <p className="sk-card-desc">{englishText(s.description, "Description is not available in English.")}</p>
                    </div>
                  </div>
                  <label className="sk-toggle" title={s.enabled ? "Enabled" : "Disabled"}>
                    <input type="checkbox" checked={s.enabled}
                      aria-label={`Enable ${s.displayName || s.name}`}
                      onChange={() => handleToggle(s, !s.enabled)} />
                    <span className="sk-toggle-track"><span className="sk-toggle-thumb" /></span>
                  </label>
                  {s.path && (
                    <button type="button" className="sk-inst-del" title="Remove"
                      onClick={() => handleRemove(s)}><DeleteIcon size="sm" /></button>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>

        {importOpen && (
          <ImportSkillModal onClose={() => setImportOpen(false)} onToast={onToast}
            onInstalled={reloadLocals} />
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
            <input className="um-search-input" value={search} placeholder="Search skills"
              onChange={(e) => setSearch(e.target.value)} />
          </div>
          <button type="button"
            className="um-btn um-btn--grey" onClick={() => setView("installed")}>
            <InstalledSkillIcon size="sm" /><span>Installed</span>
          </button>
          <button type="button" className="um-btn um-btn--grey" onClick={() => setImportOpen(true)}>
            <AddCircleIcon size="sm" /><span>Add skill</span>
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
        </div>

        {loading && !catalog && (
          <div className="ec-loading" role="status" aria-busy="true">
            <Skeleton count={5} height={28} />
          </div>
        )}
        {error && (
          <div className="ec-error">
            Could not load skills: {error}
            <button type="button" className="ec-source-btn" onClick={chooseDir}>Choose directory</button>
          </div>
        )}

        {catalog && (
          <>
            {featured.length > 0 && (
              <section className="sk-featured">
                <div className="sk-featured-head">
                  <h3 className="ec-section-title">Featured skills</h3>
                  <span className="ec-section-sub">{featured.length} built-in</span>
                </div>
                <div className="sk-featured-grid">
                  {featured.slice(0, FEATURED_WINDOW).map((s) => (
                    <SkillCatalogCard key={s.id} skill={s}
                      installed={installedNames.has(s.name.toLowerCase())} root={root}
                      onAdd={handleAdd} onOpen={setModalSkill} />
                  ))}
                </div>
              </section>
            )}

            <div className="ec-chips">
              {chips.map((c) => (
                <Chip key={c.id ?? "all"} label={c.label}
                  active={cat === c.id} onClick={() => setCat(c.id)} />
              ))}
            </div>

            {visible.length === 0 ? (
              <div className="ec-empty">
                <SparklesIcon size="xl" className="ec-empty-icon" />
                <p>{search ? `No skills match "${search}"` : "No skills in this category"}</p>
              </div>
            ) : (
              <div className="sk-grid">
                {visible.map((s) => (
                  <SkillCatalogCard key={s.id} skill={s}
                    installed={installedNames.has(s.name.toLowerCase())} root={root}
                    onAdd={handleAdd} onOpen={setModalSkill} />
                ))}
              </div>
            )}
          </>
        )}
      </div>

      {modalSkill && (
        <SkillDetailModal
          skill={modalSkill}
          installed={locals}
          onClose={() => setModalSkill(null)}
          onInstalled={reloadLocals}
          onToast={onToast}
          root={root}
        />
      )}

      {importOpen && (
        <ImportSkillModal onClose={() => setImportOpen(false)} onToast={onToast}
          onInstalled={reloadLocals} />
      )}
    </div>
  );
}
