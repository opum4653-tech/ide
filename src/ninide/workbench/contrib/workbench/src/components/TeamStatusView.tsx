/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useMemo } from "react";
import { localize } from "@ninide/nls";
import { Users } from "lucide-react";
import { deriveTeams, teamStats } from "@/lib/agent/teamDerive";
import type { ChatMessage } from "@ninide/ui-state/session-store";

interface TeamStatusViewProps {
  messages?: ChatMessage[];
}

function teamStatusLabel(status: string): string {
  switch (status) {
    case "in_progress":
      return localize("workbench.teamStatus.creating", "Creating");
    case "completed":
      return localize("workbench.teamStatus.ready", "Ready");
    case "failed":
      return localize("workbench.teamStatus.failed", "Failed");
    default:
      return status;
  }
}

export function TeamStatusView({ messages }: TeamStatusViewProps) {
  const teams = useMemo(() => {
    if (!messages) return [];
    return deriveTeams(messages);
  }, [messages]);

  const stats = useMemo(() => teamStats(teams), [teams]);

  if (teams.length === 0) return null;

  return (
    <div className="team-status-view" role="region" aria-label={localize("workbench.teamStatus.regionAria", "Team status")}>
      <div className="team-status-view__head">
        <span className="team-status-view__title">{localize("workbench.teamStatus.title", "Teams")}</span>
        <span className="team-status-view__summary">
          {localize("workbench.teamStatus.summary", "{0} teams · {1} members", stats.teamCount, stats.memberCount)}
        </span>
      </div>
      <ul className="team-status-view__list">
        {teams.map((t) => (
          <li
            key={t.id}
            className={"team-status-view__row team-status-view__row--" + t.status}
          >
            <span className="team-status-view__icon"><Users size={16} aria-hidden="true" /></span>
            <div className="team-status-view__info">
              <div className="team-status-view__name-line">
                <span className="team-status-view__team-id">{t.teamId || localize("workbench.teamStatus.unnamed", "(Unnamed)")}</span>
                <span className="team-status-view__status">
                  {teamStatusLabel(t.status)}
                </span>
              </div>
              {t.members.length > 0 && (
                <div className="team-status-view__members">
                  {t.members.map((m, i) => (
                    <span key={i} className="team-status-view__member-chip">
                      {m}
                    </span>
                  ))}
                </div>
              )}
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
