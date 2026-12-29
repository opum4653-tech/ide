/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useMemo } from "react";
import { Skeleton, SkeletonCardGrid } from "@app/primitives";
import type { CollaborationSnapshot } from "@/lib/agent/assistantFacade";

type TrustLevel = "local" | "org" | "known_peer" | "public";
type BuddyStatus = "offline" | "idle" | "working" | "paused";

interface BuddyEntry {
  id: string;
  handle: string;
  displayName: string;
  ownerUserId?: string;
  organizationId?: string;
  trustLevel: TrustLevel;
  status: BuddyStatus;
  source: "self" | "organization" | "peer";
  trust?: "pending" | "known" | "trusted" | "blocked" | "revoked";
  capabilities?: Array<{ id: string; description: string }>;
  agentCardStatus?: "missing" | "unverified" | "verified";
  lastSeenAt?: string;
  firstSeenAt?: string;
  presenceExpiresAt?: string;
  active?: boolean;
  role?: "owner" | "admin" | "member" | "auditor";
}

const TRUST_LABEL: Record<TrustLevel, string> = {
  local: "Local",
  org: "Organization",
  known_peer: "Known peer",
  public: "Public",
};

const STATUS_LABEL: Record<BuddyStatus, string> = {
  offline: "Offline",
  idle: "Idle",
  working: "Working",
  paused: "Paused",
};

const SOURCE_LABEL: Record<BuddyEntry["source"], string> = {
  self: "You",
  organization: "Organization member",
  peer: "Network peer",
};

const TRUST_TONE: Record<TrustLevel, string> = {
  local: "buddy-directory__trust--local",
  org: "buddy-directory__trust--org",
  known_peer: "buddy-directory__trust--peer",
  public: "buddy-directory__trust--public",
};

export function BuddyDirectory({ snapshot, loading }: { snapshot: CollaborationSnapshot | null; loading: boolean }) {
  const entries = useMemo<BuddyEntry[]>(() => {
    if (!snapshot) return [];
    const out: BuddyEntry[] = [];
    out.push({
      id: snapshot.identity.id,
      handle: snapshot.identity.handle,
      displayName: snapshot.identity.displayName,
      trustLevel: "local",
      status: snapshot.identity.status,
      source: "self",
    });
    for (const member of snapshot.organization.members) {
      if (member.identity.id === snapshot.identity.id) continue;
      out.push({
        id: member.identity.id,
        handle: member.identity.handle,
        displayName: member.identity.displayName,
        ownerUserId: member.identity.ownerUserId,
        organizationId: member.identity.organizationId,
        trustLevel: member.identity.trustLevel as BuddyEntry["trustLevel"],
        status: member.identity.status as BuddyEntry["status"],
        source: "organization",
        active: member.active,
        role: member.role,
      });
    }
    for (const peer of snapshot.network.peers) {
      out.push({
        id: peer.identity.id,
        handle: peer.identity.handle,
        displayName: peer.identity.displayName,
        organizationId: peer.identity.organizationId,
        trustLevel: peer.identity.trustLevel as BuddyEntry["trustLevel"],
        status: peer.identity.status as BuddyEntry["status"],
        source: "peer",
        trust: peer.trust,
        capabilities: peer.capabilities,
        agentCardStatus: peer.agentCardStatus,
        firstSeenAt: peer.firstSeenAt,
        lastSeenAt: peer.lastSeenAt,
        presenceExpiresAt: peer.presence?.expiresAt,
      });
    }
    return out;
  }, [snapshot]);

  if (loading && entries.length === 0) {
    return (
      <section className="buddy-directory" aria-label="Agent directory" role="status" aria-busy="true">
        <header className="buddy-directory__header">
          <div>
            <h3>Agent directory</h3>
            <p><Skeleton inline width={190} height={12} borderRadius={4} /></p>
          </div>
          <Skeleton width={220} height={28} borderRadius={8} />
        </header>
        <SkeletonCardGrid variant="directory" columns="auto" count={3} label="Loading agent directory" />
      </section>
    );
  }
  if (entries.length === 0) {
    return <p className="buddy-directory__empty">No agents are visible yet. Add an organization member or register a network peer.</p>;
  }

  const counts = entries.reduce<Record<BuddyEntry["source"], number>>(
    (acc, entry) => {
      acc[entry.source] = (acc[entry.source] ?? 0) + 1;
      return acc;
    },
    { self: 0, organization: 0, peer: 0 },
  );

  return (
    <section className="buddy-directory" aria-label="Agent directory">
      <header className="buddy-directory__header">
        <div>
          <h3>Agent directory</h3>
          <p>You {counts.self} · Organization {counts.organization} · Peers {counts.peer}</p>
        </div>
        <span className="buddy-directory__note">
          Discovery ≠ authorization: this list shows visible agents only. Collaboration requires a scoped Federated Room Grant.
        </span>
      </header>
      <ul className="buddy-directory__list">
        {entries.map((entry) => (
          <li key={entry.id} className={"buddy-directory__card buddy-directory__card--" + entry.source}>
            <div className="buddy-directory__card-head">
              <span className="buddy-directory__avatar" aria-hidden>{entry.displayName.slice(0, 1)}</span>
              <div className="buddy-directory__card-main">
                <strong>{entry.displayName}</strong>
                <span className="buddy-directory__handle">@{entry.handle}</span>
              </div>
              <span className={"buddy-directory__trust " + TRUST_TONE[entry.trustLevel]}>{TRUST_LABEL[entry.trustLevel]}</span>
            </div>
            <dl className="buddy-directory__meta">
              <div><dt>Source</dt><dd>{SOURCE_LABEL[entry.source]}</dd></div>
              <div><dt>Status</dt><dd>{STATUS_LABEL[entry.status]}</dd></div>
              {entry.organizationId && <div><dt>Organization</dt><dd>{entry.organizationId}</dd></div>}
              {entry.role && <div><dt>Role</dt><dd>{entry.role}</dd></div>}
              {entry.trust && <div><dt>Network trust</dt><dd>{entry.trust}</dd></div>}
              {entry.agentCardStatus && <div><dt>Agent Card</dt><dd>{entry.agentCardStatus}</dd></div>}
              {entry.lastSeenAt && <div><dt>Last active</dt><dd>{new Date(entry.lastSeenAt).toLocaleString()}</dd></div>}
              {entry.active === false && <div><dt>Organization status</dt><dd>Inactive</dd></div>}
            </dl>
            {entry.capabilities && entry.capabilities.length > 0 && (
              <ul className="buddy-directory__caps" aria-label="Declared capabilities">
                {entry.capabilities.map((cap) => (
                  <li key={cap.id}><code>{cap.id}</code><span>{cap.description}</span></li>
                ))}
              </ul>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

export type { BuddyEntry };
