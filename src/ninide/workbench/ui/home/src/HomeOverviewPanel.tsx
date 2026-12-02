/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Check, Circle } from "lucide-react";

const DEFAULT_ACTIVITY: string[] = [];
const DEFAULT_TODO: { id: string; text: string; done: boolean }[] = [];
const DEFAULT_TOOLS: string[] = [];

export interface HomeOverviewPanelProps {
  activity?: string[];
  todo?: { id: string; text: string; done: boolean }[];
  tools?: string[];
}

export function HomeOverviewPanel({
  activity = DEFAULT_ACTIVITY,
  todo = DEFAULT_TODO,
  tools = DEFAULT_TOOLS,
}: HomeOverviewPanelProps) {
  return (
    <aside className="home-overview-panel" aria-label="Overview">
      <section className="home-overview-section home-overview-section--activity">
        <h3 className="home-overview-section__title">Recent Activity</h3>
        {activity.length === 0 ? (
          <p className="home-overview-section__empty" style={{ fontSize: "var(--wb-font-size-sm, 12px)", color: "var(--wb-description-foreground, #888)", padding: "8px 0" }}>
            No recent activity
          </p>
        ) : (
          <ul className="home-overview-section__list">
            {activity.map((line, i) => (
              <li key={i} className="home-overview-section__item">
                {line}
              </li>
            ))}
          </ul>
        )}
      </section>
      <section className="home-overview-section home-overview-section--todo">
        <h3 className="home-overview-section__title">To-Do</h3>
        {todo.length === 0 ? (
          <p className="home-overview-section__empty" style={{ fontSize: "var(--wb-font-size-sm, 12px)", color: "var(--wb-description-foreground, #888)", padding: "8px 0" }}>
            No pending tasks
          </p>
        ) : (
          <ul className="home-overview-section__list">
            {todo.map((item) => (
              <li
                key={item.id}
                className={`home-overview-section__item ${item.done ? "is-done" : ""}`}
              >
                <span aria-hidden="true">{item.done ? <Check size={14} /> : <Circle size={14} />}</span>
                <span>{item.text}</span>
              </li>
            ))}
          </ul>
        )}
      </section>
      {tools.length > 0 && (
        <section className="home-overview-section home-overview-section--tools">
          <h3 className="home-overview-section__title">Tools</h3>
          <div className="home-overview-section__chips">
            {tools.map((chip) => (
              <span key={chip} className="home-overview-section__chip">
                {chip}
              </span>
            ))}
          </div>
        </section>
      )}
    </aside>
  );
}
