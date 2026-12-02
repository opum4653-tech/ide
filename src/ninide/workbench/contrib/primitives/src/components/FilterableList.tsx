/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useMemo, useState, type ReactNode } from "react";

export interface FilterableListItem<T> {
   
  id: string;
   
  record: T;
}

export interface FilterableListProps<T> {
  items: readonly T[];
   
  getHaystack: (record: T) => string | readonly string[];
   
  initialQuery?: string;
   
  emptyState?: ReactNode;
   
  header?: ReactNode;
   
  className?: string;
   
  children: (visible: readonly FilterableListItem<T>[]) => ReactNode;
}

export function FilterableList<T>({
  items,
  getHaystack,
  initialQuery = "",
  emptyState,
  header,
  className,
  children,
}: FilterableListProps<T>) {
  const [query, setQuery] = useState(initialQuery);

  const visible = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return items.map((record, index) => ({ id: `idx-${index}`, record }));
    return items
      .filter((record) => {
        const haystack = getHaystack(record);
        const parts = Array.isArray(haystack) ? haystack : [haystack];
        return parts.some((part) => typeof part === "string" && part.toLowerCase().includes(needle));
      })
      .map((record, index) => ({ id: `idx-${index}`, record }));
  }, [items, query, getHaystack]);

  return (
    <section className={className}>
      {header}
      <input
        type="search"
        value={query}
        onChange={(event) => setQuery(event.currentTarget.value)}
        placeholder="Filter…"
        aria-label="Filter list"
      />
      {visible.length === 0 ? (emptyState ?? <p>No matches.</p>) : children(visible)}
    </section>
  );
}
