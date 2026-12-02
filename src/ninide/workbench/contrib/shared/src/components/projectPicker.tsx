/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useEffect, useRef, useState } from "react";
import { localize } from "@ninide/nls";
import type { RefItem } from "@ninide/ui-state/projects-store";
import { CheckIcon } from "@ninide/ui-primitives/icons";
import {
  connectorsDefaultRoot,
  connectorsLoad,
  expertsDefaultRoot,
  expertsLoad,
  skillsCatalogDefaultRoot,
  skillsCatalogLoad,
} from "@ninide/ui-contract/pi-client";

export const PICKER_OPTIONS: Record<"connectors" | "experts" | "skills", RefItem[]> = {
  connectors: [
    { id: "tdocs", name: "Tencent Docs" },
    { id: "notion", name: "Notion" },
    { id: "github", name: "GitHub" },
    { id: "tapd", name: "TAPD" },
    { id: "wecom", name: "WeCom" },
  ],
  experts: [
    { id: "ex_code_review", name: "Code Review Expert" },
    { id: "ex_product", name: "Product Analyst" },
    { id: "ex_research", name: "Researcher" },
    { id: "ex_doc", name: "Documentation Expert" },
  ],
  skills: [
    { id: "sk_research", name: "Deep Research" },
    { id: "sk_xlsx", name: "Spreadsheet Processing" },
    { id: "sk_pptx", name: "Presentation Generation" },
    { id: "sk_search", name: "Web Search" },
  ],
};

export function useLiveProjectPickerOptions(): Record<"connectors" | "experts" | "skills", RefItem[]> {
  const [options, setOptions] = useState<Record<"connectors" | "experts" | "skills", RefItem[]>>({
    connectors: [],
    experts: [],
    skills: [],
  });
  useEffect(() => {
    let cancelled = false;
    void Promise.allSettled([
      connectorsDefaultRoot().then((root) => connectorsLoad(root || undefined)),
      expertsDefaultRoot().then((root) => expertsLoad(root || undefined)),
      skillsCatalogDefaultRoot().then((root) => skillsCatalogLoad(root || undefined)),
    ]).then(([connectors, experts, skills]) => {
      if (cancelled) return;
      setOptions({
        connectors: connectors.status === "fulfilled" ? connectors.value.connectors.map((item) => ({ id: item.id, name: item.name })) : [],
        experts: experts.status === "fulfilled" ? experts.value.experts.map((item) => ({ id: item.id, name: item.name })) : [],
        skills: skills.status === "fulfilled" ? skills.value.skills.map((item) => ({ id: item.id, name: item.name })) : [],
      });
    });
    return () => { cancelled = true; };
  }, []);
  return options;
}

export interface ProjectTemplate {
  id: string;
  title: string;
  desc: string;
  instructions: string;
  connectors: RefItem[];
  experts: RefItem[];
  skills: RefItem[];
}

const r = (kind: keyof typeof PICKER_OPTIONS, id: string): RefItem => {
  const hit = PICKER_OPTIONS[kind].find((o) => o.id === id);
  return hit ?? { id, name: id };
};

export const TEMPLATE_OPTIONS: ProjectTemplate[] = [
  {
    id: "custom",
    title: "Custom",
    desc: "Blank project",
    instructions: "",
    connectors: [],
    experts: [],
    skills: [],
  },
  {
    id: "product-requirements",
    title: "Product Requirements Flow",
    desc: "End-to-end requirements planning, PRD authoring, and QA sign-off",
    instructions:
      "You are a product owner assistant. Cover requirements gathering, PRD drafting, engineering scheduling, and QA sign-off, producing structured documents and action checklists.",
    connectors: [r("connectors", "tapd"), r("connectors", "tdocs")],
    experts: [r("experts", "ex_product")],
    skills: [r("skills", "sk_research")],
  },
  {
    id: "market-research",
    title: "Market & Competitor Research",
    desc: "Deep research, competitor teardown, and report review",
    instructions:
      "You are a market research analyst. Conduct deep research and competitor analysis and deliver clear, review-ready research reports.",
    connectors: [r("connectors", "tdocs")],
    experts: [r("experts", "ex_research")],
    skills: [r("skills", "sk_research"), r("skills", "sk_search")],
  },
  {
    id: "team-knowledge-base",
    title: "Team Knowledge Base",
    desc: "Continuously capture SOPs, lessons learned, and FAQs",
    instructions:
      "You are a knowledge management assistant. Help capture SOPs, lessons learned, and FAQs into a structured team knowledge base.",
    connectors: [r("connectors", "notion"), r("connectors", "tdocs")],
    experts: [r("experts", "ex_doc")],
    skills: [],
  },
  {
    id: "project-delivery",
    title: "Project Delivery",
    desc: "Manage client requirements, schedules, risks, and weekly status reports",
    instructions:
      "You are a project delivery manager. Manage client requirements, schedules, risks, and weekly reports to keep project delivery on track.",
    connectors: [r("connectors", "tdocs")],
    experts: [r("experts", "ex_product")],
    skills: [r("skills", "sk_pptx"), r("skills", "sk_xlsx")],
  },
  {
    id: "bug-tracking-qa",
    title: "Bug Tracking & QA",
    desc: "Track bugs continuously, unify test cases, and document sign-off",
    instructions:
      "You are a QA assistant. Track bugs continuously, organize test cases, and provide clear verification outcomes.",
    connectors: [r("connectors", "github")],
    experts: [r("experts", "ex_code_review")],
    skills: [r("skills", "sk_search")],
  },
];

export function getTemplate(id?: string): ProjectTemplate | undefined {
  return TEMPLATE_OPTIONS.find((t) => t.id === id);
}

export function ConfigRow({
  label,
  items,
  onAdd,
  onRemove,
}: {
  label: string;
  items: RefItem[];
  onAdd: () => void;
  onRemove: (id: string) => void;
}) {
  return (
    <div className="proj-config-row">
      <div className="proj-config-row__head">
        <span className="proj-config-row__label">
          {label} <span className="proj-config-row__opt">{localize("shared.projectPicker.optional", "(optional)")}</span>
        </span>
        <button type="button" className="proj-config-row__add" onClick={onAdd}>
          {localize("shared.projectPicker.add", "+ Add")}
        </button>
      </div>
      {items.length > 0 && (
        <div className="proj-config-row__chips">
          {items.map((it) => (
            <span key={it.id} className="proj-chip">
              <span className="proj-chip__name">{it.name}</span>
              <button
                type="button"
                className="proj-chip__x"
                aria-label={localize("shared.projectPicker.removeAria", "Remove {0}", it.name)}
                onClick={() => onRemove(it.id)}
              >
                ×
              </button>
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

export function RefPickerDialog({
  title,
  options,
  selected,
  onCancel,
  onConfirm,
}: {
  title: string;
  options: RefItem[];
  selected: RefItem[];
  onCancel: () => void;
  onConfirm: (items: RefItem[]) => void;
}) {
  const [picked, setPicked] = useState<RefItem[]>(selected);
  const toggle = (o: RefItem) =>
    setPicked((prev) =>
      prev.some((p) => p.id === o.id) ? prev.filter((p) => p.id !== o.id) : [...prev, o],
    );

  return (
    <div className="modal-overlay">
      {null}
      <button
        type="button"
        aria-label={localize("shared.projectPicker.closePickerAria", "Close {0} selector", title)}
        tabIndex={-1}
        onClick={onCancel}
        style={{
          position: "absolute",
          inset: 0,
          zIndex: 0,
          background: "transparent",
          border: 0,
          padding: 0,
          cursor: "default",
        }}
      />
      <div
        className="create-colleague-dialog proj-picker-dialog"
        role="dialog"
        aria-modal="true"
        aria-label={localize("shared.projectPicker.addTitleAria", "Add {0}", title)}
        style={{ position: "relative", zIndex: 1 }}
      >
        <div className="create-colleague-header">
          <h3>{localize("shared.projectPicker.addHeading", "Add {0}", title)}</h3>
          <button className="create-colleague-close" onClick={onCancel} aria-label={localize("shared.projectPicker.closeAria", "Close")}>
            ×
          </button>
        </div>
        <div className="create-colleague-body proj-picker-body">
          {options.map((o) => {
            const on = picked.some((p) => p.id === o.id);
            return (
              <button
                key={o.id}
                type="button"
                className={`proj-picker-item${on ? " proj-picker-item--on" : ""}`}
                onClick={() => toggle(o)}
              >
                <span className={`proj-picker-check${on ? " proj-picker-check--on" : ""}`}>
                  {on && <CheckIcon size="sm" />}
                </span>
                <span>{o.name}</span>
              </button>
            );
          })}
        </div>
        <div className="create-colleague-footer">
          <button className="btn btn--ghost" onClick={onCancel}>{localize("shared.projectPicker.cancel", "Cancel")}</button>
          <button className="btn btn--primary" onClick={() => onConfirm(picked)}>{localize("shared.projectPicker.confirm", "Confirm")}</button>
        </div>
      </div>
    </div>
  );
}

export function useOutsideClose<T extends HTMLElement>(open: boolean, onClose: () => void) {
  const ref = useRef<T>(null);
  useEffect(() => {
    if (!open) return;
    const h = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) onClose();
    };
    document.addEventListener("mousedown", h);
    return () => document.removeEventListener("mousedown", h);
  }, [open, onClose]);
  return ref;
}
