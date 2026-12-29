/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useCallback, useEffect, useMemo, useState } from "react";
import { Plus, Sparkles, Trash2 } from "lucide-react";
import { Button, RefreshButton, SkeletonCardGrid } from "@app/primitives";
import { confirm, openOne } from "@app/platform/electronApi";
import {
  skillsAdd,
  skillsList,
  skillsRemove,
  skillsToggle,
} from "@app/contract/ninsorAgentClient";
import type { SkillInfo } from "@app/sharedTypes";
import styles from "./CustomizePage.module.css";

export interface SkillsPanelProps {
  searchQuery?: string;
  onToast?: (msg: string) => void;
}

export function SkillsPanel({ searchQuery = "", onToast }: SkillsPanelProps) {
  const [skills, setSkills] = useState<SkillInfo[]>([]);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);

  const loadSkills = useCallback(async () => {
    setLoading(true);
    try {
      const list = await skillsList();
      setSkills(Array.isArray(list) ? list : []);
    } catch (err) {
      onToast?.(`Failed to load skills: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setLoading(false);
    }
  }, [onToast]);

  useEffect(() => {
    void loadSkills();
  }, [loadSkills]);

  const handleToggle = async (skill: SkillInfo) => {
    setBusy(skill.name);
    try {
      await skillsToggle(skill.name, !skill.enabled);
      await loadSkills();
    } catch (err) {
      onToast?.(`Toggle skill failed: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBusy(null);
    }
  };

  const handleAdd = async () => {
    const selected = await openOne({
      directory: true,
      multiple: false,
      title: "Select skill folder",
    });
    if (!selected) return;
    setBusy("add-skill");
    try {
      await skillsAdd(selected);
      onToast?.("Skill added");
      await loadSkills();
    } catch (err) {
      onToast?.(`Add skill failed: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBusy(null);
    }
  };

  const handleRemove = async (skill: SkillInfo) => {
    if (!skill.path) return;
    if (!await confirm(`Remove skill "${skill.displayName || skill.name}"?`, { tone: "danger" })) return;
    setBusy(skill.name);
    try {
      await skillsRemove(skill.path);
      onToast?.(`Removed "${skill.displayName || skill.name}"`);
      await loadSkills();
    } catch (err) {
      onToast?.(`Remove skill failed: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setBusy(null);
    }
  };

  const queryKey = searchQuery.trim().toLowerCase();
  const filtered = useMemo(() => {
    if (!queryKey) return skills;
    return skills.filter(
      (skill) =>
        skill.name.toLowerCase().includes(queryKey) ||
        (skill.displayName ?? "").toLowerCase().includes(queryKey) ||
        (skill.description ?? "").toLowerCase().includes(queryKey) ||
        (skill.scope ?? "").toLowerCase().includes(queryKey),
    );
  }, [skills, queryKey]);

  return (
    <div className={styles.sectionBlock} data-testid="customize-skills-panel">
      <div className={styles.sectionToolbar}>
        <span className={styles.sectionHeadingLabel}>Skills</span>
        <div className={styles.sectionToolbarActions}>
          <RefreshButton
            variant="ghost"
            size="sm"
            iconSize={13}
            onRefresh={loadSkills}
            loading={loading}
            disabled={loading}
          >
            Refresh
          </RefreshButton>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            leadingIcon={<Plus size={14} />}
            onClick={() => void handleAdd()}
            disabled={busy === "add-skill"}
          >
            Add skill
          </Button>
        </div>
      </div>

      {loading ? (
        <SkeletonCardGrid variant="feature" columns={2} count={4} label="Loading skills" />
      ) : filtered.length === 0 ? (
        <div className={styles.emptyState}>
          <Sparkles size={28} strokeWidth={1.5} className={styles.emptyIcon} aria-hidden="true" />
          <p className={styles.emptyTitle}>
            {queryKey ? "No matching skills found" : "No skills installed yet"}
          </p>
          <p className={styles.emptyDesc}>
            {queryKey
              ? "Try a different search term."
              : "Add a local skill folder or install a skill plugin from Discover."}
          </p>
        </div>
      ) : (
        <div className={styles.itemGrid}>
          {filtered.map((skill) => (
            <div key={`${skill.scope ?? "local"}:${skill.name}`} className={styles.itemRow}>
              <div className={styles.itemIcon} aria-hidden="true">
                <Sparkles size={18} strokeWidth={1.75} />
              </div>
              <div className={styles.itemBody}>
                <div className={styles.itemTitle}>{skill.displayName || skill.name}</div>
                <div className={styles.itemDesc}>
                  {skill.description || (skill.scope ? `Scope: ${skill.scope}` : "Installed skill")}
                </div>
              </div>
              <div className={styles.itemActions}>
                <Button
                  type="button"
                  variant={skill.enabled ? "primary" : "secondary"}
                  size="sm"
                  disabled={busy === skill.name}
                  onClick={() => void handleToggle(skill)}
                >
                  {skill.enabled ? "On" : "Off"}
                </Button>
                {skill.path && (
                  <button
                    type="button"
                    className={`${styles.iconActionBtn} ${styles.iconActionBtnDanger}`}
                    disabled={busy === skill.name}
                    onClick={() => void handleRemove(skill)}
                    aria-label={`Remove ${skill.displayName || skill.name}`}
                    title="Remove skill"
                  >
                    <Trash2 size={15} strokeWidth={1.75} />
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
