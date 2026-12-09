/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { memo, useMemo, useState, type ReactNode } from "react";
import {
  CheckCircle2,
  Code,
  Cpu,
  Database,
  ExternalLink,
  FileText,
  Folder,
  Globe,
  Headset,
  Layers,
  Lock,
  Package,
  Rocket,
  Search,
  ShieldCheck,
  Sparkles,
  Terminal,
  Wrench,
  Zap,
} from "lucide-react";
import { MarkdownPre } from "./MarkdownPre";

export interface MarkdownCardItem {
  title: string;
  description?: string;
  image?: string;
  icon?: string;
  href?: string;
  badge?: string;
}

export interface MarkdownCardGroup {
  title?: string;
  columns?: number;
  items: MarkdownCardItem[];
}

export interface MarkdownCardsPayload {
  title?: string;
  subtitle?: string;
  groups: MarkdownCardGroup[];
}

const LUCIDE_ICON_MAP: Record<string, ReactNode> = {
  globe: <Globe size={18} strokeWidth={1.75} />,
  "shield-check": <ShieldCheck size={18} strokeWidth={1.75} />,
  shield: <ShieldCheck size={18} strokeWidth={1.75} />,
  zap: <Zap size={18} strokeWidth={1.75} />,
  lightning: <Zap size={18} strokeWidth={1.75} />,
  headset: <Headset size={18} strokeWidth={1.75} />,
  support: <Headset size={18} strokeWidth={1.75} />,
  code: <Code size={18} strokeWidth={1.75} />,
  terminal: <Terminal size={18} strokeWidth={1.75} />,
  database: <Database size={18} strokeWidth={1.75} />,
  layers: <Layers size={18} strokeWidth={1.75} />,
  cpu: <Cpu size={18} strokeWidth={1.75} />,
  sparkles: <Sparkles size={18} strokeWidth={1.75} />,
  check: <CheckCircle2 size={18} strokeWidth={1.75} />,
  folder: <Folder size={18} strokeWidth={1.75} />,
  file: <FileText size={18} strokeWidth={1.75} />,
  package: <Package size={18} strokeWidth={1.75} />,
  wrench: <Wrench size={18} strokeWidth={1.75} />,
  search: <Search size={18} strokeWidth={1.75} />,
  rocket: <Rocket size={18} strokeWidth={1.75} />,
  lock: <Lock size={18} strokeWidth={1.75} />,
};

export function parseMarkdownCardsPayload(raw: string): MarkdownCardsPayload | null {
  const trimmed = (raw || "").trim();
  if (!trimmed.startsWith("{") || !trimmed.endsWith("}")) return null;
  try {
    const parsed = JSON.parse(trimmed) as unknown;
    if (!parsed || typeof parsed !== "object") return null;
    const obj = parsed as Record<string, unknown>;
    if (!Array.isArray(obj.groups)) return null;
    const groups: MarkdownCardGroup[] = [];
    for (const grp of obj.groups) {
      if (!grp || typeof grp !== "object") continue;
      const g = grp as Record<string, unknown>;
      if (!Array.isArray(g.items)) continue;
      const items: MarkdownCardItem[] = [];
      for (const it of g.items) {
        if (!it || typeof it !== "object") continue;
        const item = it as Record<string, unknown>;
        if (typeof item.title !== "string" || !item.title.trim()) continue;
        const safeImage =
          typeof item.image === "string" && /^https?:\/\//i.test(item.image.trim())
            ? item.image.trim()
            : undefined;
        const safeHref =
          typeof item.href === "string" && /^https?:\/\//i.test(item.href.trim())
            ? item.href.trim()
            : undefined;
        items.push({
          title: item.title.trim(),
          description: typeof item.description === "string" ? item.description.trim() : undefined,
          image: safeImage,
          icon: typeof item.icon === "string" ? item.icon.trim() : undefined,
          href: safeHref,
          badge: typeof item.badge === "string" ? item.badge.trim() : undefined,
        });
      }
      if (items.length > 0) {
        groups.push({
          title: typeof g.title === "string" ? g.title.trim() : undefined,
          columns: typeof g.columns === "number" && g.columns >= 1 && g.columns <= 4 ? g.columns : undefined,
          items,
        });
      }
    }
    if (groups.length === 0) return null;
    return {
      title: typeof obj.title === "string" ? obj.title.trim() : undefined,
      subtitle: typeof obj.subtitle === "string" ? obj.subtitle.trim() : undefined,
      groups,
    };
  } catch {
    return null;
  }
}

function CardIcon({ name }: { name?: string }) {
  if (!name) return null;
  const key = name.toLowerCase();
  if (key.startsWith("codicon-")) {
    return <span className={`codicon ${key}`} aria-hidden="true" />;
  }
  return LUCIDE_ICON_MAP[key] ?? <Layers size={18} strokeWidth={1.75} />;
}

function CardItemView({ item }: { item: MarkdownCardItem }) {
  const [imgFailed, setImgFailed] = useState(false);
  const showImage = Boolean(item.image && !imgFailed);

  const inner = (
    <>
      {showImage ? (
        <div className="md-cards__media">
          <img
            src={item.image}
            alt={item.title}
            loading="lazy"
            className="md-cards__img"
            onError={() => setImgFailed(true)}
          />
        </div>
      ) : item.icon ? (
        <div className="md-cards__icon-box" aria-hidden="true">
          <CardIcon name={item.icon} />
        </div>
      ) : null}
      <div className="md-cards__item-body">
        <div className="md-cards__item-head">
          <span className="md-cards__item-title">{item.title}</span>
          {item.badge && <span className="md-cards__item-badge">{item.badge}</span>}
          {item.href && <ExternalLink size={12} className="md-cards__ext" aria-hidden="true" />}
        </div>
        {item.description && <p className="md-cards__item-desc">{item.description}</p>}
      </div>
    </>
  );

  if (item.href) {
    return (
      <a
        href={item.href}
        target="_blank"
        rel="noopener noreferrer"
        className="md-cards__item md-cards__item--link"
      >
        {inner}
      </a>
    );
  }
  return <div className="md-cards__item">{inner}</div>;
}

export const MarkdownCards = memo(function MarkdownCards({ content }: { content: string }) {
  const payload = useMemo(() => parseMarkdownCardsPayload(content), [content]);

  if (!payload) {
    return (
      <MarkdownPre language="cards" code={content}>
        <code className="language-cards">{content}</code>
      </MarkdownPre>
    );
  }

  return (
    <section className="md-cards" aria-label={payload.title || "Grouped cards"}>
      {(payload.title || payload.subtitle) && (
        <header className="md-cards__header">
          {payload.title && <h4 className="md-cards__title">{payload.title}</h4>}
          {payload.subtitle && <p className="md-cards__subtitle">{payload.subtitle}</p>}
        </header>
      )}
      <div className="md-cards__groups">
        {payload.groups.map((group, gIdx) => {
          const cols = group.columns ?? (group.items.length === 1 ? 1 : group.items.length >= 4 ? 2 : 2);
          return (
            <div key={`${group.title ?? "group"}-${gIdx}`} className="md-cards__group">
              {group.title && <div className="md-cards__group-title">{group.title}</div>}
              <div
                className="md-cards__grid"
                style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}
              >
                {group.items.map((item, iIdx) => (
                  <CardItemView key={`${item.title}-${iIdx}`} item={item} />
                ))}
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
});
