/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { AssistantCalendarPanel } from "./AssistantCalendarPanel";
import { CalendarDays, ChevronRight, FileCheck, GitBranch, Inbox, ListTodo, ShieldCheck, Users } from "lucide-react";
import { lazy, Suspense, useCallback, useEffect, useState } from "react";
import { useProjectsStore } from "@app/state/projectsStore";
import { assistantFacade, type CollaborationSnapshot } from "@/lib/agent/assistantFacade";
import { collaborationAddOrganizationMember, collaborationGrantDelegation, collaborationRegisterNetworkPeer, collaborationRemoveOrganizationMember } from "@app/contract/ninsorAgentClient";
import { RendererContributionView } from "./RendererContributionView";
import { Select, Skeleton, SkeletonCardGrid, SkeletonShapeBlock } from "@app/primitives";
import { ConfirmDialog } from "@app/dialogs";
import { RecoveryList } from "./RecoveryList";
import { WorkflowBlackboard } from "./WorkflowBlackboard";
import { BuddyDirectory } from "./BuddyDirectory";
import type { RendererContribution } from "@app/rendererHost";
import type { AssistantWorkspaceSection } from "@app/shared";

const AssistantsPanel = lazy(() =>
  import("@app/settings").then((m) => ({ default: m.AssistantsPanel })),
);

export type { AssistantWorkspaceSection } from "@app/shared";

export interface AssistantWorkspacePanelProps {
  section: AssistantWorkspaceSection;
  onToast?: (message: string) => void;
  onNavigate?: (label: string) => void;
  onGoHome?: () => void;
}

const SECTION_META: Record<AssistantWorkspaceSection, { title: string; description: string }> = {
  inbox: { title: "Unified Inbox", description: "Centralized handling of emails, agent delegations, approval requests, and deliverables." },
  calendar: { title: "Calendar", description: "View local schedules, room assignments, and calendar conflicts." },
  tasks: { title: "Cross-Project Tasks", description: "Monitor task states, progress, deliverables, and manual checkpoints." },
  workflows: { title: "Workflow DAG", description: "Multi-agent workflow execution, pausing, resuming, and audit trails." },
  rooms: { title: "Collaboration Rooms", description: "Shared collaboration spaces connecting users and agents with scoped contexts." },
  buddies: { title: "Assistants & Agents", description: "Manage personal assistants, organization agents, and connected peers." },
  network: { title: "Agent Network", description: "Discover local peers and service proposals in sandboxed environments." },
  capabilities: { title: "Capabilities & Policies", description: "Review capability contracts, boundaries, permissions, and policies." },
  evidence: { title: "Evidence & Audit", description: "Inspect deliverables, provenance, verification checks, and activity logs." },
  recovery: { title: "Side-Effect Recovery", description: "Review persisted pending side-effects requiring explicit confirmation." },
};

const SECTION_ICON = { inbox: Inbox, calendar: CalendarDays, tasks: ListTodo, workflows: GitBranch, rooms: Users, buddies: Users, network: Users, capabilities: ShieldCheck, evidence: FileCheck, recovery: ShieldCheck } as const;

export { assistantWorkspaceSectionFromRoute } from "@app/shared";

export function AssistantExtensionPanel({ contribution, onToast }: { contribution: RendererContribution; onToast?: (message: string) => void; onGoHome?: () => void; onNavigate?: (label: string) => void }) {
  const payload = contribution.payload;
  const title = payload.title ?? payload.label ?? contribution.id;
  const description = payload.description ?? "Assistant workspace extension provided by plugin.";
  return (
    <div className="assistant-workspace assistant-workspace--extension">
      <header className="assistant-workspace__header">
        <div className="assistant-workspace__header-main">
          <div><h1>{title}</h1><p>{description}</p></div>
        </div>
      </header>
      <section className="assistant-workspace__content">
        <div className="assistant-workspace__hero-card">
          <div className="assistant-workspace__hero-icon"><Users size={24} /></div>
          <div><h2>{title}</h2><p>{description}</p></div>
        </div>
        <RendererContributionView contribution={contribution} onPlaceholder={onToast} />
      </section>
    </div>
  );
}

export function AssistantWorkspacePanel({ section, onToast, onNavigate }: AssistantWorkspacePanelProps) {
  const meta = SECTION_META[section];
  const Icon = SECTION_ICON[section];
  const [snapshot, setSnapshot] = useState<CollaborationSnapshot | null>(null);
  const [loading, setLoading] = useState(true);

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      setSnapshot(await assistantFacade.snapshot());
    } catch (error) {
      onToast?.(`Failed to read collaboration data: ${String(error).replace(/^Error:\s*/u, "")}`);
    } finally {
      setLoading(false);
    }
  }, [onToast]);

  useEffect(() => { void refresh(); }, [refresh]);

  useEffect(() => {
    let disposed = false;
    let unlisten: (() => void) | undefined;
    void assistantFacade.onUpdate(() => {
      if (!disposed) void refresh();
    }).then((cleanup) => {
      if (disposed) cleanup();
      else unlisten = cleanup;
    });
    return () => {
      disposed = true;
      unlisten?.();
    };
  }, [refresh]);

  if (loading && !snapshot) {
    return (
      <div className="assistant-workspace">
        <AssistantWorkspaceHeader section={section} />
        <section className="assistant-workspace__content" role="status" aria-busy="true">
          <div className="assistant-workspace__hero-card">
            <div className="assistant-workspace__hero-icon"><Icon size={24} /></div>
            <div><h2>{meta.title}</h2><p>{meta.description}</p></div>
          </div>
          <SkeletonShapeBlock shape="entry-list" count={5} />
        </section>
      </div>
    );
  }

  if (section === "buddies") {
    return (
      <div className="assistant-workspace assistant-workspace--buddies">
        <AssistantWorkspaceHeader section={section} />
        <section className="assistant-workspace__content assistant-workspace__content--buddies">
          <div className="assistant-workspace__hero-card">
            <div className="assistant-workspace__hero-icon"><Icon size={24} /></div>
            <div><h2>Personal, organization, and peer agents</h2><p>Your personal assistant stays local; organization members and least-privilege delegations appear here.</p></div>
          </div>
          <IdentityEditor snapshot={snapshot} onToast={onToast} />
          <OrganizationList
            snapshot={snapshot}
            loading={loading}
            onAddMember={async (input) => { await assistantFacade.addOrganizationMember(input); await refresh(); }}
            onGrant={async (input) => { await assistantFacade.grantDelegation(input); await refresh(); }}
            onRevoke={async (delegationId) => { await assistantFacade.revokeDelegation(delegationId); await refresh(); }}
            onToast={onToast}
          />
          <Suspense fallback={<div className="assistant-workspace__loading"><SkeletonCardGrid variant="assistant" columns="auto" count={4} label="Loading assistants" /></div>}>
            <AssistantsPanel onToast={onToast} />
          </Suspense>
          <ProjectionNotice snapshot={snapshot} loading={loading} onRefresh={refresh} onNavigate={onNavigate} section={section} />
        </section>
      </div>
    );
  }

  if (section === "calendar") {
    return <div className="assistant-workspace"><AssistantWorkspaceHeader section={section} /><section className="assistant-workspace__content"><AssistantCalendarPanel onToast={onToast} /><ProjectionNotice snapshot={snapshot} loading={loading} onRefresh={refresh} onNavigate={onNavigate} section={section} /></section></div>;
  }

  if (section === "network") {
    return (
      <div className="assistant-workspace">
        <AssistantWorkspaceHeader section={section} />
        <section className="assistant-workspace__content">
          <div className="assistant-workspace__hero-card">
            <div className="assistant-workspace__hero-icon"><Icon size={24} /></div>
            <div><h2>{meta.title}</h2><p>{meta.description}</p></div>
          </div>
          <BuddyDirectory snapshot={snapshot} loading={loading} />
          <NetworkList snapshot={snapshot} loading={loading} onTrust={async (peerId, trust) => { await assistantFacade.setNetworkPeerTrust(peerId, trust); await refresh(); }} onRegister={async (input) => { await assistantFacade.registerNetworkPeer(input); await refresh(); }} onAddTrustRoot={async (publicKeyPem) => { await assistantFacade.addNetworkTrustRoot(publicKeyPem); await refresh(); }} onRevokeTrustRoot={async (keyRef) => { await assistantFacade.revokeNetworkTrustRoot(keyRef); await refresh(); }} onBid={async (offerId, proposalId, providerId, acceptedDataScopes) => { await assistantFacade.submitNetworkBid({ offerId, proposalId, providerId, message: "Local sandbox agent bid", acceptedDataScopes, validUntil: new Date(Date.now() + 60 * 60_000).toISOString() }); await refresh(); }} onAward={async (bidId) => { await assistantFacade.awardNetworkBid(bidId); await refresh(); }} onRetry={async () => { await assistantFacade.retryNetworkDeliveries(); await refresh(); }} onPropose={async (input) => { await assistantFacade.proposeNetworkService(input); await refresh(); }} onPublish={async (input) => { await assistantFacade.publishNetworkOffer(input); await refresh(); }} onNegotiate={async (input) => { await assistantFacade.negotiateNetworkCapability(input); await refresh(); }} onRevokeAgreement={async (agreementId) => { await assistantFacade.revokeNetworkCapabilityAgreement(agreementId, "Capability agreement revoked in the Assistant workspace"); await refresh(); }} onToast={onToast} />
          <ProjectionNotice snapshot={snapshot} loading={loading} onRefresh={refresh} onNavigate={onNavigate} section={section} />
        </section>
      </div>
    );
  }

  if (section === "inbox") {
    return (
      <div className="assistant-workspace">
          <AssistantWorkspaceHeader section={section} />
        <section className="assistant-workspace__content">
          <div className="assistant-workspace__hero-card">
            <div className="assistant-workspace__hero-icon"><Icon size={24} /></div>
            <div><h2>{meta.title}</h2><p>{meta.description}</p></div>
          </div>
          <ProjectionList title="Pending Items" empty="There are no pending Buddy or email items." items={snapshot?.inbox.filter((item) => !item.read) ?? []} loading={loading} onAck={async (eventId) => { await assistantFacade.ackInbox(eventId); await refresh(); }} />
          <ApprovalList approvals={snapshot?.organization.approvals.filter((approval) => approval.status === "pending") ?? []} onDecision={async (approvalId, approved) => { await assistantFacade.decideApproval({ approvalId, approved, reason: approved ? "Manually approved" : "Manually rejected" }); await refresh(); }} />
          <ProjectionNotice snapshot={snapshot} loading={loading} onRefresh={refresh} onNavigate={onNavigate} section={section} />
        </section>
      </div>
    );
  }

  if (section === "tasks") {
    return (
      <div className="assistant-workspace">
        <AssistantWorkspaceHeader section={section} />
        <section className="assistant-workspace__content">
          <div className="assistant-workspace__hero-card">
            <div className="assistant-workspace__hero-icon"><Icon size={24} /></div>
            <div><h2>{meta.title}</h2><p>{meta.description}</p></div>
          </div>
          <TaskProposalForm onCreated={() => void refresh()} onToast={onToast} />
          <WorkflowProposalForm personalBuddyId={snapshot?.identity.id ?? "buddy-local"} organizationMembers={snapshot?.organization.members ?? []} onCreated={() => void refresh()} onToast={onToast} />
          <TaskList tasks={snapshot?.tasks ?? []} controls={snapshot?.organization.taskControls ?? []} loading={loading} onRequestApproval={async (taskId) => { await assistantFacade.requestApproval({ taskId, actions: ["external:send"], reason: "This task requires an external side effect" }); await refresh(); }} onExecute={async (taskId) => { const task = snapshot?.tasks.find((entry) => entry.taskId === taskId); const result = await assistantFacade.execute(taskId); const label = task?.mode === "organization" ? "Organization agent" : "Personal agent"; onToast?.(`${label} ${result.status === "accepted" ? "completed and verified" : result.status}: ${result.evidenceCount} evidence items`); await refresh(); }} onControl={async (taskId, action) => { await assistantFacade.controlTask({ taskId, action, reason: action === "takeover" ? "Manual takeover of an overdue task" : "Manual task control" }); await refresh(); }} onToast={onToast} />
          <WorkflowList workflows={snapshot?.workflows ?? []} onExecute={async (workflowId) => { const result = await assistantFacade.executeWorkflow(workflowId); onToast?.(`Workflow ${result.status === "accepted" ? "completed and verified" : result.status}`); await refresh(); }} />
          <ProjectionNotice snapshot={snapshot} loading={loading} onRefresh={refresh} onNavigate={onNavigate} section={section} />
        </section>
      </div>
    );
  }

  if (section === "workflows") {
    return (
      <div className="assistant-workspace">
        <AssistantWorkspaceHeader section={section} />
        <section className="assistant-workspace__content">
          <div className="assistant-workspace__hero-card">
            <div className="assistant-workspace__hero-icon"><Icon size={24} /></div>
            <div><h2>{meta.title}</h2><p>{meta.description}</p></div>
          </div>
          <WorkflowProposalForm personalBuddyId={snapshot?.identity.id ?? "buddy-local"} organizationMembers={snapshot?.organization.members ?? []} onCreated={() => void refresh()} onToast={onToast} />
          <WorkflowBlackboard workflows={snapshot?.workflows ?? []} personalProviderId={snapshot?.identity.id} onExecute={async (workflowId) => { const result = await assistantFacade.executeWorkflow(workflowId); onToast?.(`Workflow ${result.status === "accepted" ? "completed and verified" : result.status}`); await refresh(); }} onControl={async (workflowId, action) => { await assistantFacade.controlWorkflow({ workflowId, action, reason: action === "takeover" ? "Manual takeover" : "Manual workflow control" }); await refresh(); }} />
          <ProjectionNotice snapshot={snapshot} loading={loading} onRefresh={refresh} onNavigate={onNavigate} section={section} />
        </section>
      </div>
    );
  }

  if (section === "rooms" || section === "capabilities" || section === "evidence" || section === "recovery" ) {
    return (
      <div className="assistant-workspace">
        <AssistantWorkspaceHeader section={section} />
        <section className="assistant-workspace__content">
          <div className="assistant-workspace__hero-card">
            <div className="assistant-workspace__hero-icon"><Icon size={24} /></div>
            <div><h2>{meta.title}</h2><p>{meta.description}</p></div>
          </div>
          {section === "rooms" && <><RoomList rooms={snapshot?.rooms ?? []} organizationMembers={snapshot?.organization.members ?? []} loading={loading} onAddMember={async (input) => { await assistantFacade.addRoomMember(input); await refresh(); }} onRemoveMember={async (input) => { await assistantFacade.removeRoomMember(input); await refresh(); }} onToast={onToast} /><FederatedGrantList grants={snapshot?.federatedRoomGrants ?? []} rooms={snapshot?.rooms ?? []} organizationMembers={snapshot?.organization.members ?? []} networkPeers={snapshot?.network.peers ?? []} loading={loading} onIssue={async (input) => { await assistantFacade.issueFederatedRoomGrant(input); await refresh(); }} onRevoke={async (grantId) => { await assistantFacade.revokeFederatedRoomGrant(grantId); await refresh(); }} onToast={onToast} /></>}
          {section === "capabilities" && <CapabilityList snapshot={snapshot} loading={loading} />}
          {section === "evidence" && <ActivityList activity={snapshot?.activity ?? []} loading={loading} />}
          {section === "recovery" && <><SideEffectIntentList intents={snapshot?.sideEffectIntents ?? []} onCancel={async (intentId) => { await assistantFacade.cancelSideEffect(intentId, "Side effect cancelled in the Assistant workspace"); await refresh(); }} onToast={onToast} /><RecoveryList onToast={onToast} /></>}
          <ProjectionNotice snapshot={snapshot} loading={loading} onRefresh={refresh} onNavigate={onNavigate} section={section} />
        </section>
      </div>
    );
  }

  return (
    <div className="assistant-workspace">
        <AssistantWorkspaceHeader section={section} />
      <section className="assistant-workspace__content">
        <div className="assistant-workspace__hero-card">
          <div className="assistant-workspace__hero-icon"><Icon size={24} /></div>
          <div>
            <h2>{meta.title}</h2>
            <p>{meta.description}</p>
          </div>
        </div>
        <div className="assistant-workspace__grid">
          <WorkspaceCard title={cardTitle(section, 0)} description={cardDescription(section, 0)} value={cardValue(section, 0, snapshot)} loading={loading} />
          <WorkspaceCard title={cardTitle(section, 1)} description={cardDescription(section, 1)} value={cardValue(section, 1, snapshot)} loading={loading} />
          <WorkspaceCard title={cardTitle(section, 2)} description={cardDescription(section, 2)} value={cardValue(section, 2, snapshot)} loading={loading} />
        </div>
        <ProjectionNotice snapshot={snapshot} loading={loading} onRefresh={refresh} onNavigate={onNavigate} section={section} />
      </section>
    </div>
  );
}

function SideEffectIntentList({ intents, onCancel, onToast }: { intents: NonNullable<CollaborationSnapshot["sideEffectIntents"]>; onCancel: (intentId: string) => Promise<void>; onToast?: (message: string) => void }) {
  const statusLabel: Record<string, string> = { pending: "Pending approval", approved: "Approved", consumed: "In progress", completed: "Completed", failed: "Failed", rejected: "Rejected", cancelled: "Cancelled", expired: "Expired" };
  const active = intents.filter((intent) => ["pending", "approved", "consumed"].includes(intent.status));
  const runCancel = async (intentId: string) => {
    try { await onCancel(intentId); onToast?.("Side-effect authorization cancelled"); } catch (error) { onToast?.(`Could not cancel side effect: ${String(error).replace(/^Error:\s*/u, "")}`); }
  };
  return <section className="assistant-workspace__projection"><div className="assistant-workspace__projection-header"><div><h3>Collaboration side-effect authorizations</h3><p>Email, automation, and cross-agent external actions require one-time authorization. Legacy records without authorization intent remain blocked.</p></div><span>{active.length} active</span></div>{intents.length === 0 ? <p className="assistant-workspace__projection-empty">No collaboration side-effect authorizations.</p> : <div className="assistant-workspace__projection-list">{intents.slice(0, 20).map((intent) => <article key={intent.intentId} className="assistant-workspace__projection-item"><div><strong>{intent.summary}</strong><p>{intent.capability} · {intent.action} · {statusLabel[intent.status] ?? intent.status} · Task {intent.taskId} · Expires {new Date(intent.expiresAt).toLocaleString()}</p>{intent.error && <p>{intent.error}</p>}</div><span className="assistant-workspace__projection-actions">{["pending", "approved"].includes(intent.status) && <button type="button" onClick={() => void runCancel(intent.intentId)}>Cancel</button>}</span></article>)}</div>}</section>;
}

function ProjectionNotice({ snapshot, loading, onRefresh, onNavigate, section }: { snapshot: CollaborationSnapshot | null; loading: boolean; onRefresh: () => Promise<void>; onNavigate?: (label: string) => void; section: AssistantWorkspaceSection }) {
  return <div className="assistant-workspace__notice">
    <div>
      <strong>{snapshot ? `${snapshot.mode} collaboration data connected` : "Connecting to collaboration data"}</strong>
      <span>{snapshot ? `${snapshot.identity.displayName} status: ${snapshot.identity.status}; last updated ${new Date(snapshot.updatedAt).toLocaleTimeString()}.` : "Room, inbox, task, and audit summaries are read through restricted main-process IPC."}</span>
    </div>
    <button type="button" onClick={() => void onRefresh()}>{loading ? "Loading…" : "Refresh"}</button>
    {section === "capabilities" && <button type="button" onClick={() => onNavigate?.("Experts")}>Manage skills and connectors <ChevronRight size={15} /></button>}
  </div>;
}

function ProjectionList({ title, empty, items, loading, onAck, onAckEmail, onOpenEmail }: { title: string; empty: string; items: CollaborationSnapshot["inbox"]; loading: boolean; onAck?: (eventId: string) => Promise<void>; onAckEmail?: (accountId: string, threadId: string, messageDate?: string) => Promise<void>; onOpenEmail?: (item: CollaborationSnapshot["inbox"][number]) => void }) {
  return <section className="assistant-workspace__projection">
    <div className="assistant-workspace__projection-header"><h3>{title}</h3><span>{loading ? <Skeleton inline width={72} height={12} borderRadius={4} /> : `${items.length} items`}</span></div>
    {items.length === 0 && !loading ? <p className="assistant-workspace__projection-empty">{empty}</p> : loading && items.length === 0 ? <SkeletonShapeBlock shape="entry-list" count={3} /> : <div className="assistant-workspace__projection-list">{items.slice(0, 8).map((item) => <article key={item.id} className="assistant-workspace__projection-item"><div><strong>{item.title}</strong><p>{item.summary}</p></div><span>{item.source === "email" ? <><button type="button" className="assistant-workspace__projection-ack" onClick={() => onOpenEmail?.(item)}>Open email</button>{item.emailAccountId && item.emailThreadId && onAckEmail ? <button type="button" className="assistant-workspace__projection-ack" onClick={() => void onAckEmail(item.emailAccountId!, item.emailThreadId!, item.createdAt)}>Mark handled</button> : null}</> : onAck && <button type="button" className="assistant-workspace__projection-ack" onClick={() => void onAck(item.eventId)}>Acknowledge</button>}</span></article>)}</div>}
  </section>;
}

function ApprovalList({ approvals, onDecision }: { approvals: CollaborationSnapshot["organization"]["approvals"]; onDecision: (approvalId: string, approved: boolean) => Promise<void> }) {
  return <section className="assistant-workspace__projection">
    <div className="assistant-workspace__projection-header"><h3>Organization approvals</h3><span>{approvals.length} pending</span></div>
    {approvals.length === 0 ? <p className="assistant-workspace__projection-empty">No external actions are awaiting a decision.</p> : <div className="assistant-workspace__projection-list">{approvals.map((approval) => <article key={approval.id} className="assistant-workspace__projection-item"><div><strong>{approval.reason}</strong><p>{approval.taskId} · {approval.actions.join(", ")}</p></div><span className="assistant-workspace__projection-actions"><button type="button" onClick={() => void onDecision(approval.id, true)}>Approve</button><button type="button" onClick={() => void onDecision(approval.id, false)}>Reject</button></span></article>)}</div>}
  </section>;
}

function OrganizationList({ snapshot, loading, onAddMember, onRemoveMember, onGrant, onRevoke, onToast }: { snapshot: CollaborationSnapshot | null; loading: boolean; onAddMember: (input: Parameters<typeof collaborationAddOrganizationMember>[0]) => Promise<void>; onRemoveMember?: (input: Parameters<typeof collaborationRemoveOrganizationMember>[0]) => Promise<void>; onGrant: (input: Parameters<typeof collaborationGrantDelegation>[0]) => Promise<void>; onRevoke: (delegationId: string) => Promise<void>; onToast?: (message: string) => void }) {
  const organization = snapshot?.organization;
  const [memberId, setMemberId] = useState("");
  const [memberHandle, setMemberHandle] = useState("");
  const [memberName, setMemberName] = useState("");
  const [memberOwner, setMemberOwner] = useState("");
  const [memberRole, setMemberRole] = useState<"member" | "admin" | "auditor">("member");
  const [granteeId, setGranteeId] = useState(organization?.members[0]?.identity.id ?? "");
  const [allowedCapabilities, setAllowedCapabilities] = useState("research");
  const [allowedDataScopes, setAllowedDataScopes] = useState("room:personal-room");
  const [taskId, setTaskId] = useState("");
  const [roomId, setRoomId] = useState("");
  const [expiresAt, setExpiresAt] = useState(() => new Date(Date.now() + 60 * 60_000).toISOString().slice(0, 16));
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!granteeId && organization?.members[0]?.identity.id) setGranteeId(organization.members[0].identity.id);
  }, [granteeId, organization?.members]);
  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    const capabilities = allowedCapabilities.split(",").map((value) => value.trim()).filter(Boolean);
    const scopes = allowedDataScopes.split(",").map((value) => value.trim()).filter(Boolean);
    if (!granteeId.trim() || capabilities.length === 0 || scopes.length === 0 || !expiresAt || busy) return;
    setBusy(true);
    try {
      await onGrant({ granteeId: granteeId.trim(), ...(taskId.trim() ? { taskId: taskId.trim() } : {}), ...(roomId.trim() ? { roomId: roomId.trim() } : {}), allowedCapabilities: capabilities, allowedDataScopes: scopes, expiresAt: new Date(expiresAt).toISOString() });
      setTaskId("");
      setRoomId("");
    } catch (error) {
      onToast?.(`Could not create delegation: ${String(error).replace(/^Error:\s*/u, "")}`);
    } finally {
      setBusy(false);
    }
  };
  const submitMember = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!memberId.trim() || !memberHandle.trim() || !memberName.trim() || !memberOwner.trim() || busy) return;
    setBusy(true);
    try {
      await onAddMember({ id: memberId.trim(), handle: memberHandle.trim(), displayName: memberName.trim(), ownerUserId: memberOwner.trim(), role: memberRole });
      setMemberId("");
      setMemberHandle("");
      setMemberName("");
      setMemberOwner("");
    } catch (error) {
      onToast?.(`Could not add organization agent: ${String(error).replace(/^Error:\s*/u, "")}`);
    } finally {
      setBusy(false);
    }
  };
  const revoke = async (delegationId: string) => {
    if (busy) return;
    setBusy(true);
    try { await onRevoke(delegationId); } catch (error) { onToast?.(`Could not revoke delegation: ${String(error).replace(/^Error:\s*/u, "")}`); } finally { setBusy(false); }
  };
  const [pendingRemove, setPendingRemove] = useState<{ id: string; name: string } | null>(null);
  const removeMember = async (memberId: string) => {
    if (busy || !onRemoveMember) return;
    setBusy(true);
    try { await onRemoveMember({ memberId }); setPendingRemove(null); } catch (error) { onToast?.(`Could not remove organization agent: ${String(error).replace(/^Error:\s*/u, "")}`); } finally { setBusy(false); }
  };
  return <section className="assistant-workspace__organization-grid">
    <section className="assistant-workspace__projection">
      <div className="assistant-workspace__projection-header"><div><h3>Organization agents</h3><p>Members can receive delegated work within the organization. Configure their capabilities and data scopes separately.</p></div><span>{loading ? <Skeleton inline width={72} height={12} borderRadius={4} /> : `${organization?.members.length ?? 0} members`}</span></div>
      <form className="assistant-workspace__member-form" onSubmit={(event) => void submitMember(event)}>
        <input aria-label="Member ID" placeholder="Agent ID" value={memberId} onChange={(event) => setMemberId(event.target.value)} disabled={busy} />
        <input aria-label="Member handle" placeholder="Handle, e.g. researcher" value={memberHandle} onChange={(event) => setMemberHandle(event.target.value)} disabled={busy} />
        <input aria-label="Member display name" placeholder="Display name" value={memberName} onChange={(event) => setMemberName(event.target.value)} disabled={busy} />
        <input aria-label="Member owner" placeholder="Owner user ID" value={memberOwner} onChange={(event) => setMemberOwner(event.target.value)} disabled={busy} />
        <Select aria-label="Member role" value={memberRole} onValueChange={(val) => setMemberRole(val as typeof memberRole)} disabled={busy} align="left">
          <option value="member">Member</option><option value="admin">Administrator</option><option value="auditor">Auditor</option>
        </Select>
        <button type="submit" disabled={busy || !memberId.trim() || !memberHandle.trim() || !memberName.trim() || !memberOwner.trim()}>{busy ? "Submitting…" : "Add organization agent"}</button>
      </form>
      {(organization?.members ?? []).map((member) => (
        <article key={member.identity.id} className="assistant-workspace__projection-item">
          <div><strong>{member.identity.displayName}</strong><p>@{member.identity.handle} · {member.identity.id}</p></div>
          <span className="assistant-workspace__projection-actions">
            <span className="assistant-workspace__projection-tag">{member.role}</span>
            {onRemoveMember && member.identity.id !== snapshot?.identity.id && (
              <button type="button" onClick={() => setPendingRemove({ id: member.identity.id, name: member.identity.displayName })} disabled={busy}>Remove</button>
            )}
          </span>
        </article>
      ))}
      {pendingRemove && onRemoveMember && (
        <ConfirmDialog
          open
          title={`Remove ${pendingRemove.name}?`}
          description="The agent's existing delegations will be revoked and new authorizations denied. The event log will retain an audit record."
          confirmLabel="Remove agent"
          cancelLabel="Cancel"
          tone="danger"
          busy={busy}
          onCancel={() => setPendingRemove(null)}
          onConfirm={() => void removeMember(pendingRemove.id)}
        />
      )}
    </section>
    <section className="assistant-workspace__projection">
      <div className="assistant-workspace__projection-header"><div><h3>Least-privilege delegations</h3><p>Each delegation is scoped to an agent, capabilities, data, and an expiration. The main runtime blocks execution after revocation.</p></div><span>{loading ? <Skeleton inline width={86} height={12} borderRadius={4} /> : `${organization?.delegations.length ?? 0} delegations`}</span></div>
      <form className="assistant-workspace__delegation-form" onSubmit={(event) => void submit(event)}>
        <Select aria-label="Delegated agent" value={granteeId} onValueChange={setGranteeId} disabled={busy || (organization?.members.length ?? 0) === 0} align="left">
          <option value="">Select an organization agent</option>
          {(organization?.members ?? []).filter((member) => member.active).map((member) => <option key={member.identity.id} value={member.identity.id}>{member.identity.displayName} · {member.identity.id}</option>)}
        </Select>
        <input aria-label="Delegated capabilities" placeholder="Capabilities, comma-separated, e.g. research,calendar" value={allowedCapabilities} onChange={(event) => setAllowedCapabilities(event.target.value)} disabled={busy} />
        <input aria-label="Delegated data scopes" placeholder="Data scopes, comma-separated, e.g. room:personal-room" value={allowedDataScopes} onChange={(event) => setAllowedDataScopes(event.target.value)} disabled={busy} />
        <input aria-label="Task scope" placeholder="Optional task ID" value={taskId} onChange={(event) => setTaskId(event.target.value)} disabled={busy} />
        <input aria-label="Room scope" placeholder="Optional room ID" value={roomId} onChange={(event) => setRoomId(event.target.value)} disabled={busy} />
        <input aria-label="Delegation expiration" type="datetime-local" value={expiresAt} onChange={(event) => setExpiresAt(event.target.value)} disabled={busy} />
        <button type="submit" disabled={busy || !granteeId || (organization?.members.length ?? 0) === 0}>{busy ? "Submitting…" : "Create delegation"}</button>
      </form>
      {(organization?.delegations ?? []).length === 0 ? <p className="assistant-workspace__projection-empty">No organization delegations yet. Set capabilities, data scopes, and an expiration before execution.</p> : (organization?.delegations ?? []).map((grant) => <article key={grant.id} className="assistant-workspace__projection-item"><div><strong>{grant.granteeId}</strong><p>{grant.allowedCapabilities.join(", ")} · {grant.allowedDataScopes.join(", ")}{grant.taskId ? ` · Task ${grant.taskId}` : ""}{grant.roomId ? ` · Room ${grant.roomId}` : ""}</p></div><span className="assistant-workspace__projection-actions">{grant.revokedAt ? "Revoked" : <><span>Until {new Date(grant.expiresAt).toLocaleString()}</span><button type="button" disabled={busy} onClick={() => void revoke(grant.id)}>Revoke</button></>}</span></article>)}
    </section>
  </section>;
}

function NetworkList({ snapshot, loading, onTrust, onRegister, onAddTrustRoot, onRevokeTrustRoot, onBid, onAward, onRetry, onPropose, onPublish, onNegotiate, onRevokeAgreement, onToast }: { snapshot: CollaborationSnapshot | null; loading: boolean; onTrust: (peerId: string, trust: "known" | "trusted" | "blocked") => Promise<void>; onRegister: (input: Parameters<typeof collaborationRegisterNetworkPeer>[0]) => Promise<void>; onAddTrustRoot: (publicKeyPem: string) => Promise<void>; onRevokeTrustRoot: (keyRef: string) => Promise<void>; onBid: (offerId: string, proposalId: string, providerId: string, acceptedDataScopes: string[]) => Promise<void>; onAward: (bidId: string) => Promise<void>; onRetry: () => Promise<void>; onPropose: (input: { capabilityId: string; objective: string; dataScopes: string[]; artifactTypes: string[]; expiresAt: string }) => Promise<void>; onPublish: (input: { providerId: string; capabilityId: string; title: string; description: string; acceptedDataScopes: string[]; acceptedArtifactTypes: string[]; approval: "never" | "before_external_commit" | "always"; validUntil: string; visibility: "known_peers" | "directory" }) => Promise<void>; onNegotiate: (input: { offerId: string; proposalId: string; providerId: string }) => Promise<void>; onRevokeAgreement: (agreementId: string) => Promise<void>; onToast?: (message: string) => void }) {
  const network = snapshot?.network;
  const [proposalCapability, setProposalCapability] = useState("research");
  const [proposalObjective, setProposalObjective] = useState("");
  const [offerTitle, setOfferTitle] = useState("");
  const [offerCapability, setOfferCapability] = useState("research");
  const [offerDescription, setOfferDescription] = useState("");
  const [peerId, setPeerId] = useState("");
  const [peerHandle, setPeerHandle] = useState("");
  const [peerName, setPeerName] = useState("");
  const [peerOwner, setPeerOwner] = useState("");
  const [peerOrganization, setPeerOrganization] = useState("");
  const [peerCapabilityId, setPeerCapabilityId] = useState("");
  const [peerCapabilityDescription, setPeerCapabilityDescription] = useState("");
  const [trustRootPem, setTrustRootPem] = useState("");
  const [actionBusy, setActionBusy] = useState(false);
  const submitProposal = async (event: React.FormEvent) => { event.preventDefault(); if (!proposalObjective.trim() || actionBusy) return; setActionBusy(true); try { await onPropose({ capabilityId: proposalCapability, objective: proposalObjective.trim(), dataScopes: ["public:brief"], artifactTypes: ["brief"], expiresAt: new Date(Date.now() + 60 * 60_000).toISOString() }); setProposalObjective(""); } catch (error) { onToast?.(`Network proposal failed: ${String(error).replace(/^Error:\s*/u, "")}`); } finally { setActionBusy(false); } };
  const submitOffer = async (event: React.FormEvent) => { event.preventDefault(); if (!offerTitle.trim() || !offerDescription.trim() || actionBusy) return; setActionBusy(true); try { await onPublish({ providerId: snapshot?.identity.id ?? "local-buddy", capabilityId: offerCapability, title: offerTitle.trim(), description: offerDescription.trim(), acceptedDataScopes: ["public:brief"], acceptedArtifactTypes: ["brief"], approval: "before_external_commit", validUntil: new Date(Date.now() + 24 * 60 * 60_000).toISOString(), visibility: "known_peers" }); setOfferTitle(""); setOfferDescription(""); } catch (error) { onToast?.(`Could not publish capability: ${String(error).replace(/^Error:\s*/u, "")}`); } finally { setActionBusy(false); } };
  const submitPeer = async (event: React.FormEvent) => { event.preventDefault(); if (!peerId.trim() || !peerHandle.trim() || !peerName.trim() || !peerOwner.trim() || !peerCapabilityId.trim() || !peerCapabilityDescription.trim() || actionBusy) return; setActionBusy(true); try { await onRegister({ identity: { id: peerId.trim(), handle: peerHandle.trim(), displayName: peerName.trim(), ownerUserId: peerOwner.trim(), ...(peerOrganization.trim() ? { organizationId: peerOrganization.trim() } : {}), trustLevel: "known_peer", status: "idle" }, capabilities: [{ id: peerCapabilityId.trim(), providerId: peerId.trim(), description: peerCapabilityDescription.trim(), inputSchema: {}, outputSchema: {}, procedure: [], allowedDataScopes: ["public:brief"], forbiddenDataScopes: ["private:*"], allowedActions: ["artifact:produce"], forbiddenActions: ["external:commit"], acceptanceTests: [], requiredApproval: "before_external_commit", allowDelegation: false, maxDelegationDepth: 0, visibility: "directory" }] }); setPeerId(""); setPeerHandle(""); setPeerName(""); setPeerOwner(""); setPeerOrganization(""); setPeerCapabilityId(""); setPeerCapabilityDescription(""); } catch (error) { onToast?.(`Could not add peer: ${String(error).replace(/^Error:\s*/u, "")}`); } finally { setActionBusy(false); } };
  const submitTrustRoot = async (event: React.FormEvent) => { event.preventDefault(); if (!trustRootPem.trim() || actionBusy) return; setActionBusy(true); try { await onAddTrustRoot(trustRootPem.trim()); setTrustRootPem(""); } catch (error) { onToast?.(`Could not add trust root: ${String(error).replace(/^Error:\s*/u, "")}`); } finally { setActionBusy(false); } };
  return <>
      <section className="assistant-workspace__network-banner"><strong>local-sandbox</strong><span>Relay: {snapshot?.relay.status ?? "unknown"}{snapshot?.relay.sync ? ` · Sync: ${snapshot.relay.sync.status}${snapshot.relay.sync.lastError ? ` (${snapshot.relay.sync.lastError})` : ""}` : ""} · Only identities, capability cards, summaries, and context references are exchanged; settlement is not configured.</span></section>
    <section className="assistant-workspace__projection">
      <div className="assistant-workspace__projection-header"><div><h3>Local Agent Card trust roots</h3><p>Only public keys are stored here. This local trust root is not a public directory; only Agent Cards with valid signatures can enter network workflows.</p></div><span>{network?.trustRoots.length ?? 0} keys</span></div>
      <form className="assistant-workspace__peer-form" onSubmit={(event) => void submitTrustRoot(event)}>
        <textarea aria-label="Agent Card public key" placeholder="Paste an Ed25519 public key PEM (-----BEGIN PUBLIC KEY-----)" value={trustRootPem} onChange={(event) => setTrustRootPem(event.target.value)} rows={3} />
        <button type="submit" disabled={actionBusy || !trustRootPem.trim()}>Add public-key trust root</button>
      </form>
      {network?.trustRoots.length ? <div className="assistant-workspace__projection-list">{network.trustRoots.map((root) => <article key={root.keyRef} className="assistant-workspace__projection-item"><div><strong>{root.keyRef}</strong><p>Added {new Date(root.addedAt).toLocaleString()} · {root.revokedAt ? `Revoked ${new Date(root.revokedAt).toLocaleString()}` : "Active"}</p></div><span className="assistant-workspace__projection-actions">{!root.revokedAt && <button type="button" onClick={() => void onRevokeTrustRoot(root.keyRef)}>Revoke</button>}</span></article>)}</div> : <p className="assistant-workspace__projection-empty">No local public-key trust roots are configured. Signed external Agent Cards remain unverified.</p>}
    </section>
    <section className="assistant-workspace__projection">
      <div className="assistant-workspace__projection-header"><h3>Add a peer agent</h3><span>Pending by default; trust must be established manually</span></div>
      <form className="assistant-workspace__peer-form" onSubmit={(event) => void submitPeer(event)}>
        <input aria-label="Peer id" placeholder="Buddy id" value={peerId} onChange={(event) => setPeerId(event.target.value)} />
        <input aria-label="Peer handle" placeholder="handle" value={peerHandle} onChange={(event) => setPeerHandle(event.target.value)} />
        <input aria-label="Peer display name" placeholder="Display name" value={peerName} onChange={(event) => setPeerName(event.target.value)} />
        <input aria-label="Peer owner user id" placeholder="owner user id" value={peerOwner} onChange={(event) => setPeerOwner(event.target.value)} />
        <input aria-label="Peer organization ID" placeholder="Organization ID (optional)" value={peerOrganization} onChange={(event) => setPeerOrganization(event.target.value)} />
        <input aria-label="Peer capability ID" placeholder="Capability ID" value={peerCapabilityId} onChange={(event) => setPeerCapabilityId(event.target.value)} />
        <input aria-label="Peer capability description" placeholder="Capability description" value={peerCapabilityDescription} onChange={(event) => setPeerCapabilityDescription(event.target.value)} />
        <button type="submit" disabled={actionBusy || !peerId.trim() || !peerHandle.trim() || !peerName.trim() || !peerOwner.trim() || !peerCapabilityId.trim() || !peerCapabilityDescription.trim()}>Add peer</button>
      </form>
    </section>
    <section className="assistant-workspace__projection">
      <div className="assistant-workspace__projection-header"><div><h3>Network collaboration</h3><p>Discover → negotiate → delegate. Proposals use the active Project Room when available; issue a Grant before awarding work.</p></div><span>Discover → negotiate → delegate</span></div>
      <div className="assistant-workspace__task-form-fields"><form onSubmit={(event) => void submitProposal(event)}><input aria-label="Network proposal objective" placeholder="Request public research from a peer" value={proposalObjective} onChange={(event) => setProposalObjective(event.target.value)} /><Select aria-label="Network proposal capability" value={proposalCapability} onValueChange={setProposalCapability} align="left"><option value="research">Research</option><option value="document">Documentation</option><option value="general">General planning</option></Select><button type="submit" disabled={actionBusy || !proposalObjective.trim()}>Publish proposal</button></form><form onSubmit={(event) => void submitOffer(event)}><input aria-label="Network service title" placeholder="Publish my agent service" value={offerTitle} onChange={(event) => setOfferTitle(event.target.value)} /><input aria-label="Network service description" placeholder="Service description" value={offerDescription} onChange={(event) => setOfferDescription(event.target.value)} /><Select aria-label="Network service capability" value={offerCapability} onValueChange={setOfferCapability} align="left"><option value="research">Research</option><option value="document">Documentation</option><option value="general">General planning</option></Select><button type="submit" disabled={actionBusy || !offerTitle.trim() || !offerDescription.trim()}>Publish capability</button></form></div>
    </section>
    <section className="assistant-workspace__projection">
      <div className="assistant-workspace__projection-header"><h3>Relay delivery queue</h3><span>{snapshot?.relay.pending.length ?? 0} pending</span>{(snapshot?.relay.pending.length ?? 0) > 0 && <button type="button" onClick={() => void onRetry()}>Retry pending deliveries</button>}</div>
      {snapshot?.relay.pending.length ? <div className="assistant-workspace__projection-list">{snapshot.relay.pending.map((entry) => <article key={entry.messageId} className="assistant-workspace__projection-item"><div><strong>{entry.taskId}</strong><p>{entry.messageId} · Attempt {entry.attempts}{entry.lastError ? ` · ${entry.lastError}` : ""}</p></div><span>pending</span></article>)}</div> : <p className="assistant-workspace__projection-empty">No Relay deliveries need recovery.</p>}
    </section>
    <section className="assistant-workspace__projection">
      <div className="assistant-workspace__projection-header"><h3>Discovered peers</h3><span>{loading ? <Skeleton inline width={64} height={12} borderRadius={4} /> : `${network?.peers.length ?? 0} peers`}</span></div>
      {!network?.peers.length && !loading ? <p className="assistant-workspace__projection-empty">No peers yet. Registration and discovery run in the main process; establish trust before publishing capabilities or placing bids.</p> : <div className="assistant-workspace__projection-list">{network?.peers.map((peer) => { const presenceActive = peer.presence ? Date.parse(peer.presence.expiresAt) > Date.now() : false; return <article key={peer.identity.id} className="assistant-workspace__projection-item"><div><strong>{peer.identity.displayName}</strong><p>{peer.identity.handle} · {peer.capabilities.map((capability) => capability.id).join(", ") || "No capabilities declared"}</p><small>Agent Card: {peer.agentCardStatus} · Presence: {presenceActive ? "online" : "offline"} · Last discovered: {new Date(peer.lastSeenAt).toLocaleString()}</small></div><span className="assistant-workspace__projection-actions"><em className={`assistant-workspace__trust assistant-workspace__trust--${peer.trust}`}>{peer.trust}</em>{peer.trust === "pending" && <button type="button" onClick={() => void onTrust(peer.identity.id, "known")}>Mark known</button>}{["known", "trusted"].includes(peer.trust) && <button type="button" onClick={() => void onTrust(peer.identity.id, peer.trust === "known" ? "trusted" : "blocked")}>{peer.trust === "known" ? "Increase trust" : "Block"}</button>}</span></article>; })}</div>}
    </section>
    <section className="assistant-workspace__projection">
      <div className="assistant-workspace__projection-header"><h3>Capability directory</h3><span>{network?.capabilityDirectory.length ?? 0} capabilities</span></div>
      {network?.capabilityDirectory.length ? <div className="assistant-workspace__projection-list">{network.capabilityDirectory.map((entry) => <article key={`${entry.peerId}:${entry.capability.id}`} className="assistant-workspace__projection-item"><div><strong>{entry.capability.id}</strong><p>{entry.identity.displayName} · {entry.capability.description}</p><p>Data: {entry.capability.allowedDataScopes.join(", ")} · Actions: {entry.capability.allowedActions.join(", ")}</p></div><span className="assistant-workspace__projection-actions"><em className={`assistant-calendar__status assistant-calendar__status--${entry.agentCardStatus === "verified" ? "confirmed" : entry.agentCardStatus === "unverified" ? "tentative" : "cancelled"}`}>Agent Card {entry.agentCardStatus}</em><em className={`assistant-workspace__trust assistant-workspace__trust--${entry.trust}`}>{entry.trust}</em></span></article>)}</div> : <p className="assistant-workspace__projection-empty">No discoverable capabilities yet. Peers must establish explicit trust and verify their Agent Card first.</p>}
    </section>
    <section className="assistant-workspace__projection">
      <div className="assistant-workspace__projection-header"><h3>Service marketplace</h3><span>{(network?.offers.length ?? 0) + (network?.proposals.length ?? 0) + (network?.bids.length ?? 0) + (network?.capabilityAgreements.length ?? 0)} items</span></div>
      <div className="assistant-workspace__projection-list">{network?.offers.map((offer) => { const proposal = network.proposals.find((candidate) => candidate.capabilityId === offer.capabilityId && candidate.status === "open"); const agreement = proposal && network.capabilityAgreements.find((candidate) => candidate.providerId === offer.providerId && candidate.capabilityId === offer.capabilityId && candidate.requesterId === snapshot?.identity.id && candidate.status === "accepted" && candidate.expiresAt > new Date().toISOString()); return <article key={offer.id} className="assistant-workspace__projection-item"><div><strong>{offer.title}</strong><p>{offer.capabilityId} · {offer.acceptedArtifactTypes.join(", ")}</p></div><span className="assistant-workspace__projection-actions"><em>{offer.visibility}</em>{proposal && <button type="button" onClick={() => void (agreement ? onBid(offer.id, proposal.id, offer.providerId, agreement.dataScopes) : onNegotiate({ offerId: offer.id, proposalId: proposal.id, providerId: offer.providerId }))}>{agreement ? "Place bid" : "Negotiate first"}</button>}</span></article>; })}{network?.proposals.map((proposal) => <article key={proposal.id} className="assistant-workspace__projection-item"><div><strong>Proposal {proposal.id}</strong><p>{proposal.capabilityId} · Objective digest {proposal.objectiveDigest.slice(0, 10)}…</p></div><span>{proposal.status}</span></article>)}{network?.capabilityAgreements.map((agreement) => <article key={agreement.id} className="assistant-workspace__projection-item"><div><strong>Capability agreement {agreement.id}</strong><p>{agreement.capabilityId} · Data: {agreement.dataScopes.join(", ")} · Actions: {agreement.allowedActions.join(", ")}{agreement.revokedReason ? ` · Reason: ${agreement.revokedReason}` : ""}</p></div><span className="assistant-workspace__projection-actions"><em>{agreement.approval}</em> · {agreement.status}{agreement.status === "accepted" && <button type="button" onClick={() => void onRevokeAgreement(agreement.id)}>Revoke agreement</button>}</span></article>)}{network?.bids.map((bid) => { const delivery = network.deliveries.find((candidate) => candidate.bidId === bid.id); return <article key={bid.id} className="assistant-workspace__projection-item"><div><strong>Bid {bid.id}</strong><p>{bid.message} · Agreement {bid.agreementId ?? "Not linked"}</p>{delivery?.reason && <small>{delivery.reason}</small>}</div><span className="assistant-workspace__projection-actions"><em>{delivery?.status ?? bid.status}</em>{bid.status === "submitted" && <button type="button" onClick={() => void onAward(bid.id)}>Award</button>}{delivery?.status !== "delivered" && bid.status === "awarded" && <button type="button" onClick={() => void onAward(bid.id)}>Retry delivery</button>}</span></article>; })}</div>
      {!network?.offers.length && !network?.proposals.length && !network?.capabilityAgreements.length && !network?.bids.length && <p className="assistant-workspace__projection-empty">No service proposals, agreements, bids, or offers.</p>}
    </section>
    <section className="assistant-workspace__projection">
      <div className="assistant-workspace__projection-header"><h3>Authority revocation audit</h3><span>{network?.authorityRevocations.length ?? 0} records</span></div>
      {network?.authorityRevocations.length ? <div className="assistant-workspace__projection-list">{network.authorityRevocations.slice().reverse().map((record) => <article key={`${record.authorityId}:${record.sequence}`} className="assistant-workspace__projection-item"><div><strong>{record.kind} · {record.identifier}</strong><p>{record.authorityId} · Sequence {record.sequence} · {new Date(record.revokedAt).toLocaleString()}</p></div><span>Replayed</span></article>)}</div> : <p className="assistant-workspace__projection-empty">No Authority revocations recorded.</p>}
    </section>
  </>;
}

function TaskProposalForm({ onCreated, onToast }: { onCreated: () => void; onToast?: (message: string) => void }) {
  const activeProjectId = useProjectsStore((state) => state.activeProjectId);
  const activeProject = useProjectsStore((state) => state.projects.find((project) => project.id === state.activeProjectId));
  const [title, setTitle] = useState("");
  const [objective, setObjective] = useState("");
  const [capability, setCapability] = useState("general");
  const [mode, setMode] = useState<"personal" | "organization" | "network">("personal");
  const [submitting, setSubmitting] = useState(false);
  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!title.trim() || !objective.trim() || submitting) return;
    setSubmitting(true);
    try {
      await assistantFacade.propose({
        mode,
        title,
        objective,
        capability,
        ...(activeProjectId ? { projectId: activeProjectId } : {}),
        dataScopes: mode === "network" ? ["public:brief"] : ["room:personal-room"],
        artifactTypes: ["other"],
        ...(mode === "network" ? { expiresAt: new Date(Date.now() + 60 * 60_000).toISOString() } : {}),
      });
      setTitle("");
      setObjective("");
      onCreated();
    } catch (error) {
      onToast?.(`Could not create collaboration task: ${String(error).replace(/^Error:\s*/u, "")}`);
    } finally {
      setSubmitting(false);
    }
  };
  return <form className="assistant-workspace__task-form" onSubmit={submit}>
    <div className="assistant-workspace__task-form-header"><div><h3>Start agent collaboration</h3><p>Personal, organization, and network work share one task contract. Execution, delegation, and external side effects may still require policy approval.</p>{activeProject && <small>Project context: {activeProject.name}{mode === "network" ? " · A Project Room Grant is required for delivery" : ""}</small>}</div><span>{mode === "network" ? "local-sandbox" : mode}</span></div>
    <div className="assistant-workspace__task-form-fields"><input aria-label="Task title" placeholder="Task title, e.g. organize this week's meetings" value={title} onChange={(event) => setTitle(event.target.value)} maxLength={160} /><Select aria-label="Collaboration scope" value={mode} onValueChange={(val) => setMode(val as typeof mode)} align="left"><option value="personal">Personal agent</option><option value="organization">Organization agent</option><option value="network">Open network</option></Select><Select aria-label="Task capability" value={capability} onValueChange={setCapability} align="left"><option value="general">General planning</option><option value="calendar">Calendar</option><option value="research">Research</option><option value="document">Documentation</option></Select><button type="submit" disabled={submitting || !title.trim() || !objective.trim()}>{submitting ? "Submitting…" : "Propose task"}</button></div>
    <textarea aria-label="Task objective" placeholder="Describe the goal, constraints, and expected deliverable (only a summary/digest appears in collaboration views)" value={objective} onChange={(event) => setObjective(event.target.value)} maxLength={20000} rows={3} />
  </form>;
}

function TaskList({ tasks, controls, loading, onRequestApproval, onExecute, onControl, onToast }: { tasks: CollaborationSnapshot["tasks"]; controls: CollaborationSnapshot["organization"]["taskControls"]; loading: boolean; onRequestApproval: (taskId: string) => Promise<void>; onExecute: (taskId: string) => Promise<void>; onControl: (taskId: string, action: "pause" | "resume" | "revoke" | "takeover" | "revision") => Promise<void>; onToast?: (message: string) => void }) {
  const controlFor = (taskId: string) => controls.find((control) => control.taskId === taskId);
  const run = async (operation: () => Promise<void>) => { try { await operation(); } catch (error) { onToast?.(`Collaboration action failed: ${String(error).replace(/^Error:\s*/u, "")}`); } };
  return <section className="assistant-workspace__projection"><div className="assistant-workspace__projection-header"><h3>Task timeline</h3><span>{loading ? <Skeleton inline width={64} height={12} borderRadius={4} /> : `${tasks.length} tasks`}</span></div>{tasks.length === 0 && !loading ? <p className="assistant-workspace__projection-empty">No local collaboration tasks yet. Propose a task to get started.</p> : loading && tasks.length === 0 ? <SkeletonShapeBlock shape="entry-list" count={3} /> : <div className="assistant-workspace__projection-list">{tasks.slice(0, 12).map((task) => { const control = controlFor(task.taskId); const executable = (task.mode === "personal" || task.mode === "organization") && (task.status === "proposed" || task.status === "authorized"); return <article key={task.taskId} className="assistant-workspace__projection-item"><div><strong>{task.title}</strong><p>{task.taskId} · {task.mode === "organization" ? "Organization agent" : "Personal agent"}{task.projectId ? ` · Project ${task.projectId}` : " · Standalone task"} · {new Date(task.updatedAt).toLocaleString()}{control ? ` · ${control.state}` : ""}</p></div><span className="assistant-workspace__projection-actions">{executable && <button type="button" onClick={() => void run(() => onExecute(task.taskId))}>Run and verify</button>}<button type="button" onClick={() => void run(() => onRequestApproval(task.taskId))}>Request approval</button><button type="button" onClick={() => void run(() => onControl(task.taskId, "takeover"))}>Take over</button><button type="button" onClick={() => void run(() => onControl(task.taskId, control?.state === "paused" ? "resume" : "pause"))}>{control?.state === "paused" ? "Resume" : "Pause"}</button></span></article>; })}</div>}</section>;
}

function WorkflowProposalForm({ personalBuddyId, organizationMembers, onCreated, onToast }: { personalBuddyId: string; organizationMembers: CollaborationSnapshot["organization"]["members"]; onCreated: () => void; onToast?: (message: string) => void }) {
  const activeProjectId = useProjectsStore((state) => state.activeProjectId);
  const [title, setTitle] = useState("");
  const [firstObjective, setFirstObjective] = useState("");
  const [secondObjective, setSecondObjective] = useState("");
  const [mode, setMode] = useState<"personal" | "organization">("personal");
  const [firstAgentId, setFirstAgentId] = useState(personalBuddyId);
  const [secondAgentId, setSecondAgentId] = useState(personalBuddyId);
  const [submitting, setSubmitting] = useState(false);
  const activeOrganizationMembers = organizationMembers.filter((member) => member.active);
  const agentOptions = mode === "organization"
    ? activeOrganizationMembers.map((member) => ({ id: member.identity.id, label: member.identity.displayName }))
    : [{ id: personalBuddyId, label: "Current personal agent" }];
  useEffect(() => {
    if (mode === "personal") {
      setFirstAgentId(personalBuddyId);
      setSecondAgentId(personalBuddyId);
      return;
    }
    const fallback = agentOptions[0]?.id ?? "";
    if (!agentOptions.some((agent) => agent.id === firstAgentId)) setFirstAgentId(fallback);
    if (!agentOptions.some((agent) => agent.id === secondAgentId)) setSecondAgentId(fallback);
  }, [agentOptions, firstAgentId, mode, personalBuddyId, secondAgentId]);
  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!title.trim() || !firstObjective.trim() || !secondObjective.trim() || submitting) return;
    setSubmitting(true);
    try {
      await assistantFacade.proposeWorkflow({
        title,
        mode,
        ...(activeProjectId ? { projectId: activeProjectId } : {}),
        nodes: [
          { id: "prepare", title: `${title} · Prepare`, objective: firstObjective, capability: "general", agentRef: { type: mode === "organization" ? "organization-buddy" : "personal-buddy", id: firstAgentId } },
          { id: "deliver", title: `${title} · Deliver`, objective: secondObjective, capability: "general", dependsOn: ["prepare"], agentRef: { type: mode === "organization" ? "organization-buddy" : "personal-buddy", id: secondAgentId } },
        ],
      });
      setTitle("");
      setFirstObjective("");
      setSecondObjective("");
      onCreated();
    } catch (error) {
      onToast?.(`Could not create workflow: ${String(error).replace(/^Error:\s*/u, "")}`);
    } finally {
      setSubmitting(false);
    }
  };
  return <form className="assistant-workspace__task-form" onSubmit={submit}>
    <div className="assistant-workspace__task-form-header"><div><h3>Build a multi-agent workflow</h3><p>Each node uses the same task contract. Dependent nodes wait for prior verification; failures block later steps.</p></div><span>{mode === "organization" ? "Organization DAG" : "Personal DAG"}</span></div>
    <div className="assistant-workspace__task-form-fields"><input aria-label="Workflow title" placeholder="Workflow title" value={title} onChange={(event) => setTitle(event.target.value)} maxLength={160} /><Select aria-label="Workflow scope" value={mode} onValueChange={(val) => setMode(val as typeof mode)} align="left"><option value="personal">Personal agent</option><option value="organization">Organization agent</option></Select><input aria-label="Preparation objective" placeholder="Preparation objective" value={firstObjective} onChange={(event) => setFirstObjective(event.target.value)} /><Select aria-label="Preparation agent" value={firstAgentId} onValueChange={setFirstAgentId} disabled={agentOptions.length === 0} align="left"><option value="">Select preparation agent</option>{agentOptions.map((agent) => <option key={agent.id} value={agent.id}>{agent.label}</option>)}</Select><input aria-label="Delivery objective" placeholder="Delivery objective" value={secondObjective} onChange={(event) => setSecondObjective(event.target.value)} /><Select aria-label="Delivery agent" value={secondAgentId} onValueChange={setSecondAgentId} disabled={agentOptions.length === 0} align="left"><option value="">Select delivery agent</option>{agentOptions.map((agent) => <option key={agent.id} value={agent.id}>{agent.label}</option>)}</Select><button type="submit" disabled={submitting || !title.trim() || !firstObjective.trim() || !secondObjective.trim() || !firstAgentId || !secondAgentId}>{submitting ? "Submitting…" : "Propose workflow"}</button></div>
  </form>;
}

function WorkflowList({ workflows, onExecute }: { workflows: CollaborationSnapshot["workflows"]; onExecute: (workflowId: string) => Promise<void> }) {
  return <section className="assistant-workspace__projection"><div className="assistant-workspace__projection-header"><h3>Workflow DAG</h3><span>{workflows.length} workflows</span></div>{workflows.length === 0 ? <p className="assistant-workspace__projection-empty">No multi-step workflows yet.</p> : <div className="assistant-workspace__projection-list">{workflows.slice(0, 12).map((workflow) => <article key={workflow.workflowId} className="assistant-workspace__projection-item"><div><strong>{workflow.title}</strong><p>{workflow.mode === "organization" ? "Organization agent" : "Personal agent"} · {workflow.nodes.map((node) => `${node.id}:${node.status}`).join(" → ")}</p></div><span className="assistant-workspace__projection-actions"><em>{workflow.status}</em>{(workflow.status === "proposed" || workflow.status === "failed" || workflow.status === "blocked" || workflow.status === "rejected") && <button type="button" onClick={() => void onExecute(workflow.workflowId)}>Run</button>}</span></article>)}</div>}</section>;
}

function IdentityEditor({ snapshot, onToast }: { snapshot: CollaborationSnapshot | null; onToast?: (message: string) => void }) {
  const identity = snapshot?.identity;
  const [handle, setHandle] = useState(identity?.handle ?? "");
  const [displayName, setDisplayName] = useState(identity?.displayName ?? "");
  const [busy, setBusy] = useState(false);
  useEffect(() => { setHandle(identity?.handle ?? ""); setDisplayName(identity?.displayName ?? ""); }, [identity?.handle, identity?.displayName]);
  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    try {
      await assistantFacade.updateIdentity({
        ...(handle.trim() && handle.trim() !== identity?.handle ? { handle: handle.trim() } : {}),
        ...(displayName.trim() && displayName.trim() !== identity?.displayName ? { displayName: displayName.trim() } : {}),
      });
      onToast?.("Personal identity updated");
    } catch (error) {
      onToast?.(`Could not update identity: ${String(error).replace(/^Error:\s*/u, "")}`);
    } finally { setBusy(false); }
  };
  if (!identity) return null;
  return (
    <section className="assistant-workspace__projection assistant-workspace__identity-editor">
      <div className="assistant-workspace__projection-header">
        <div>
          <h3>My personal agent</h3>
          <p>The ID and owner cannot be changed. The handle and display name persist across restarts in app/buddy-identity.json.</p>
        </div>
        <span className="assistant-workspace__projection-tag">@{identity.handle}</span>
      </div>
      <form className="assistant-workspace__member-form" onSubmit={(event) => void submit(event)}>
        <input aria-label="Buddy ID" value={identity.id} readOnly disabled />
        <input aria-label="Handle" placeholder="Handle" value={handle} onChange={(event) => setHandle(event.target.value)} disabled={busy} />
        <input aria-label="Display name" placeholder="Display name" value={displayName} onChange={(event) => setDisplayName(event.target.value)} disabled={busy} />
        <button type="submit" disabled={busy || (handle.trim() === identity.handle && displayName.trim() === identity.displayName)}>{busy ? "Saving…" : "Save"}</button>
      </form>
    </section>
  );
}

function RoomList({ rooms, organizationMembers, loading, onAddMember, onRemoveMember, onToast }: { rooms: CollaborationSnapshot["rooms"]; organizationMembers: CollaborationSnapshot["organization"]["members"]; loading: boolean; onAddMember: (input: { roomId: string; principalId: string; role?: "member" | "observer" | "agent" }) => Promise<void>; onRemoveMember: (input: { roomId: string; principalId: string }) => Promise<void>; onToast?: (message: string) => void }) {
  const [selectedRoomId, setSelectedRoomId] = useState("");
  const [selectedPrincipalId, setSelectedPrincipalId] = useState("");
  const [role, setRole] = useState<"member" | "observer" | "agent">("member");
  const [busy, setBusy] = useState(false);
  const selectedRoom = rooms.find((entry) => entry.room.id === (selectedRoomId || rooms.find((candidate) => candidate.room.kind === "team")?.room.id));
  const teamRooms = rooms.filter((entry) => entry.room.kind === "team");
  const add = async (event: React.FormEvent) => {
    event.preventDefault();
    const roomId = selectedRoom?.room.id;
    if (!roomId || !selectedPrincipalId || busy) return;
    setBusy(true);
    try { await onAddMember({ roomId, principalId: selectedPrincipalId, role }); } catch (error) { onToast?.(`Could not add member to room: ${String(error).replace(/^Error:\s*/u, "")}`); } finally { setBusy(false); }
  };
  const remove = async (roomId: string, principalId: string) => {
    if (busy) return;
    setBusy(true);
    try { await onRemoveMember({ roomId, principalId }); } catch (error) { onToast?.(`Could not remove member from room: ${String(error).replace(/^Error:\s*/u, "")}`); } finally { setBusy(false); }
  };
  return <><section className="assistant-workspace__projection"><div className="assistant-workspace__projection-header"><div><h3>Accessible rooms</h3><p>Personal rooms remain private. Members can only be managed in organization Project Rooms to protect personal context.</p></div><span>{loading ? <Skeleton inline width={68} height={12} borderRadius={4} /> : `${rooms.length} rooms`}</span></div>{rooms.map((entry) => <article key={entry.room.id} className="assistant-workspace__projection-item"><div><strong>{entry.room.handle}</strong><p>{entry.room.kind} · {entry.memberCount} members · {entry.channelCount} channels · {entry.room.id}</p></div><span>{entry.room.visibility}</span></article>)}</section><section className="assistant-workspace__projection"><div className="assistant-workspace__projection-header"><h3>Organization Project Room members</h3><span>{teamRooms.length} manageable</span></div>{teamRooms.length === 0 ? <p className="assistant-workspace__projection-empty">No organization Project Rooms yet. Start collaboration from an organization project to manage members.</p> : <><form className="assistant-workspace__room-member-form" onSubmit={(event) => void add(event)}><Select aria-label="Organization room" value={selectedRoom?.room.id ?? ""} onValueChange={setSelectedRoomId} align="left"><option value="">Select a room</option>{teamRooms.map((entry) => <option key={entry.room.id} value={entry.room.id}>{entry.room.handle}</option>)}</Select><Select aria-label="Room member" value={selectedPrincipalId} onValueChange={setSelectedPrincipalId} align="left"><option value="">Select an organization member</option>{organizationMembers.filter((member) => member.active && !(selectedRoom?.members ?? []).some((roomMember) => roomMember.principalId === member.identity.id)).map((member) => <option key={member.identity.id} value={member.identity.id}>{member.identity.displayName}</option>)}</Select><Select aria-label="Room role" value={role} onValueChange={(val) => setRole(val as typeof role)} align="left"><option value="member">Member</option><option value="observer">Observer</option><option value="agent">Agent</option></Select><button type="submit" disabled={busy || !selectedRoom?.room.id || !selectedPrincipalId}>Add to room</button></form>{teamRooms.map((entry) => <div key={entry.room.id} className="assistant-workspace__room-members"><strong>{entry.room.handle}</strong>{entry.members.map((member) => <span key={member.principalId}>{member.principalId} · {member.role}{member.role !== "owner" && <button type="button" disabled={busy} onClick={() => void remove(entry.room.id, member.principalId)}>Remove</button>}</span>)}</div>)}</>}</section></>;
}

function FederatedGrantList({ grants, rooms, organizationMembers, networkPeers, loading, onIssue, onRevoke, onToast }: { grants: NonNullable<CollaborationSnapshot["federatedRoomGrants"]>; rooms: CollaborationSnapshot["rooms"]; organizationMembers: CollaborationSnapshot["organization"]["members"]; networkPeers: CollaborationSnapshot["network"]["peers"]; loading: boolean; onIssue: (input: { projectId: string; roomId: string; principalId: string; providerOrganizationId?: string; taskId?: string; allowedCapabilities: string[]; allowedDataScopes: string[]; allowedActions: string[]; allowedOperations: Array<"endpoint.register" | "task.send" | "events.query">; expiresAt: string }) => Promise<void>; onRevoke: (grantId: string) => Promise<void>; onToast?: (message: string) => void }) {
  const [projectId, setProjectId] = useState("");
  const [roomId, setRoomId] = useState(rooms.find((entry) => entry.room.kind === "team")?.room.id ?? "");
  const [principalId, setPrincipalId] = useState(organizationMembers.find((member) => member.active)?.identity.id ?? networkPeers[0]?.identity.id ?? "");
  const [taskId, setTaskId] = useState("");
  const [capabilities, setCapabilities] = useState("research");
  const [dataScopes, setDataScopes] = useState("public:brief");
  const [actions, setActions] = useState("read:room,write:artifact");
  const [operations, setOperations] = useState<Array<"endpoint.register" | "task.send" | "events.query">>(["events.query"]);
  const [expiresAt, setExpiresAt] = useState(() => new Date(Date.now() + 60 * 60_000).toISOString().slice(0, 16));
  const [busy, setBusy] = useState(false);
  const principalOptions = [...organizationMembers.filter((member) => member.active).map((member) => ({ id: member.identity.id, label: `${member.identity.displayName} · Organization`, organizationId: member.identity.organizationId })), ...networkPeers.filter((peer) => !organizationMembers.some((member) => member.identity.id === peer.identity.id)).map((peer) => ({ id: peer.identity.id, label: `${peer.identity.displayName} · Peer`, organizationId: peer.identity.organizationId }))];
  const teamRooms = rooms.filter((entry) => entry.room.kind === "team");
  const toggleOperation = (operation: "endpoint.register" | "task.send" | "events.query") => setOperations((current) => current.includes(operation) ? current.filter((value) => value !== operation) : [...current, operation]);
  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!projectId.trim() || !roomId || !principalId || operations.length === 0) return;
    setBusy(true);
    try {
      const principal = principalOptions.find((option) => option.id === principalId);
      await onIssue({ projectId: projectId.trim(), roomId, principalId, ...(principal?.organizationId ? { providerOrganizationId: principal.organizationId } : {}), ...(taskId.trim() ? { taskId: taskId.trim() } : {}), allowedCapabilities: capabilities.split(",").map((value) => value.trim()).filter(Boolean), allowedDataScopes: dataScopes.split(",").map((value) => value.trim()).filter(Boolean), allowedActions: actions.split(",").map((value) => value.trim()).filter(Boolean), allowedOperations: operations, expiresAt: new Date(expiresAt).toISOString() });
      onToast?.("Cross-agent Room Grant issued");
    } catch (error) { onToast?.(`Could not issue Grant: ${String(error).replace(/^Error:\s*/u, "")}`); }
    finally { setBusy(false); }
  };
  return <section className="assistant-workspace__projection assistant-workspace__grant-panel">
    <div className="assistant-workspace__projection-header"><div><h3>Cross-agent Room Grants</h3><p>Authorize only specific projects, rooms, principals, capabilities, data scopes, and operations. Signing keys remain in the main process.</p></div><span>{loading ? <Skeleton inline width={68} height={12} borderRadius={4} /> : `${grants.length} grants`}</span></div>
    <form className="assistant-workspace__grant-form" onSubmit={(event) => void submit(event)}>
      <label>Project ID<input aria-label="Grant project ID" value={projectId} onChange={(event) => setProjectId(event.target.value)} placeholder="project-123" /></label>
      <label>Room<Select aria-label="Grant room" value={roomId} onValueChange={setRoomId} align="left"><option value="">Select a project room</option>{teamRooms.map((entry) => <option key={entry.room.id} value={entry.room.id}>{entry.room.handle} · {entry.room.id}</option>)}</Select></label>
      <label>Principal<Select aria-label="Grant principal" value={principalId} onValueChange={setPrincipalId} align="left"><option value="">Select a member or peer</option>{principalOptions.map((option) => <option key={option.id} value={option.id}>{option.label} · {option.id}</option>)}</Select></label>
      <label>Task ID (required for task.send)<input aria-label="Grant task ID" value={taskId} onChange={(event) => setTaskId(event.target.value)} placeholder="task-…" /></label>
      <label>Capabilities (comma-separated)<input aria-label="Grant capabilities" value={capabilities} onChange={(event) => setCapabilities(event.target.value)} /></label>
      <label>Data scopes (comma-separated)<input aria-label="Grant data scopes" value={dataScopes} onChange={(event) => setDataScopes(event.target.value)} /></label>
      <label>Actions (comma-separated)<input aria-label="Grant actions" value={actions} onChange={(event) => setActions(event.target.value)} /></label>
      <label>Expiration<input aria-label="Grant expiration" type="datetime-local" value={expiresAt} onChange={(event) => setExpiresAt(event.target.value)} /></label>
      <div className="assistant-workspace__grant-operations"><span>Operations</span>{(["endpoint.register", "task.send", "events.query"] as const).map((operation) => <label key={operation}><input type="checkbox" checked={operations.includes(operation)} onChange={() => toggleOperation(operation)} />{operation}</label>)}</div>
      <button type="submit" disabled={busy || !projectId.trim() || !roomId || !principalId || operations.length === 0}>{busy ? "Issuing…" : "Issue Grant"}</button>
    </form>
    {grants.length === 0 ? <p className="assistant-workspace__projection-empty">No cross-organization grants. Public network access and external side effects are disabled by default.</p> : <div className="assistant-workspace__projection-list">{grants.map((grant) => {
  const isCrossOrg = Boolean(grant.providerOrganizationId && grant.providerOrganizationId !== grant.organizationId);
  return <article key={grant.grantId} className={"assistant-workspace__projection-item assistant-workspace__grant-item" + (isCrossOrg ? " assistant-workspace__grant-item--cross-org" : "")} data-testid={"federated-grant-" + grant.grantId}>
    <div>
      <div className="assistant-workspace__grant-title-row">
        <strong>{grant.projectId} · {grant.roomId}</strong>
        <span className={"assistant-workspace__grant-org-badge" + (isCrossOrg ? " assistant-workspace__grant-org-badge--cross" : "")}>{isCrossOrg ? "Cross-organization" : "Same organization"}</span>
      </div>
      <p>Principals: {grant.allowedPrincipals.join(", ")} · Capabilities: {grant.allowedCapabilities.join(", ") || "Not specified"}</p>
      <p>Operations: {grant.allowedOperations.join(", ")} · Expires: {new Date(grant.expiresAt).toLocaleString()}</p>
      <p>Issuer: {grant.issuerId}</p>
      <p>Issuer organization: {grant.organizationId ?? "Not specified"} · Principal organization: {grant.providerOrganizationId ?? "(same as issuer)"}</p>
      <p>Data scopes: {grant.allowedDataScopes.join(", ") || "Not specified"}</p>
      <p>Actions: {grant.allowedActions.join(", ") || "Not specified"}</p>
    </div>
    <div className="assistant-workspace__projection-actions">
      <span className={"assistant-workspace__grant-status assistant-workspace__grant-status--" + grant.status}>{grant.status}</span>
      {grant.status === "active" && <button type="button" onClick={() => void onRevoke(grant.grantId)}>Revoke</button>}
    </div>
  </article>;
})}</div>}
  </section>;
}

function CapabilityList({ snapshot, loading }: { snapshot: CollaborationSnapshot | null; loading: boolean }) {
  const manifest = snapshot?.collaborationManifest;
  return <><section className="assistant-workspace__projection"><div className="assistant-workspace__projection-header"><div><h3>Unified collaboration protocol</h3><p>Personal, organization, and network collaboration share one main-process runtime and plugin contract.</p></div><span>{manifest?.protocol ?? (loading ? <Skeleton inline width={86} height={12} borderRadius={4} /> : "Not declared")}</span></div>{manifest && <div className="assistant-workspace__manifest"><div><strong>{manifest.pluginId}</strong><span>{manifest.capabilities.length} control-plane capabilities</span></div><p>{manifest.capabilities.map((capability) => `${capability.id} · ${capability.transport}`).join(" · ")}</p><small>{manifest.invariants.join(" · ")}</small></div>}</section><section className="assistant-workspace__projection"><div className="assistant-workspace__projection-header"><h3>Capability contracts</h3><span>{loading ? <Skeleton inline width={86} height={12} borderRadius={4} /> : `${snapshot?.capabilityCards.length ?? 0} capabilities`}</span></div>{(snapshot?.capabilityCards ?? []).slice(0, 20).map((card) => <article key={card.id} className="assistant-workspace__projection-item"><div><strong>{card.name}</strong><p>{card.source} · Input: {card.contract.input} · Output: {card.contract.output}</p></div><span>{card.status}</span></article>)}</section><section className="assistant-workspace__projection"><div className="assistant-workspace__projection-header"><h3>MCP tool governance</h3><span>{snapshot?.mcpCapabilities?.length ?? 0} capabilities</span></div>{(snapshot?.mcpCapabilities ?? []).slice(0, 20).map((capability) => <article key={`${capability.serverName}:${capability.toolName}`} className="assistant-workspace__projection-item"><div><strong>{capability.serverName} · {capability.toolName}</strong><p>{capability.providerId} · Room: {capability.roomId} · Data: {capability.dataScopes.join(", ")}</p><p>Actions: {capability.allowedActions.join(", ")}</p></div><span>{capability.status} · Approval required</span></article>)}</section><section className="assistant-workspace__policy"><h3>Effective policy</h3><p>Data scopes: {snapshot?.policy.dataScopes.join(", ") ?? <Skeleton inline width={140} height={12} borderRadius={4} />}</p><p>Allowed actions: {snapshot?.policy.allowedActions.join(", ") ?? <Skeleton inline width={120} height={12} borderRadius={4} />}</p><p>Forbidden actions: {snapshot?.policy.forbiddenActions.join(", ") ?? <Skeleton inline width={132} height={12} borderRadius={4} />}</p><strong>External side effects: approval required · Expires: {snapshot ? new Date(snapshot.policy.expiresAt).toLocaleTimeString() : <Skeleton inline width={92} height={12} borderRadius={4} />}</strong></section></>;
}

function ActivityList({ activity, loading }: { activity: CollaborationSnapshot["activity"]; loading: boolean }) {
  return <section className="assistant-workspace__projection"><div className="assistant-workspace__projection-header"><h3>Redacted event audit</h3><span>{loading ? <Skeleton inline width={68} height={12} borderRadius={4} /> : `${activity.length} events`}</span></div>{activity.length === 0 && !loading ? <p className="assistant-workspace__projection-empty">No collaboration events.</p> : <div className="assistant-workspace__projection-list">{activity.map((event) => <article key={event.id} className="assistant-workspace__projection-item"><div><strong>{event.kind}</strong><p>{event.subject ?? "Untitled"} · {new Date(event.createdAt).toLocaleString()}</p></div><span>{event.roomId ?? "scope"}</span></article>)}</div>}</section>;
}

function AssistantWorkspaceHeader({ section }: { section: AssistantWorkspaceSection }) {
  const meta = SECTION_META[section];
  return (
    <header className="assistant-workspace__header">
      <div className="assistant-workspace__header-main">
        <div>
          <h1>{meta.title}</h1>
          <p>{meta.description}</p>
        </div>
      </div>
    </header>
  );
}

function WorkspaceCard({ title, description, value, loading }: { title: string; description: string; value: string; loading: boolean }) {
  return (
    <article className="assistant-workspace__card">
      <h3>{title}</h3>
      <p>{description}</p>
      <span className="assistant-workspace__card-status">{loading ? <Skeleton inline width={48} height={16} /> : value}</span>
    </article>
  );
}

function cardValue(section: AssistantWorkspaceSection, index: number, snapshot: CollaborationSnapshot | null): string {
  if (!snapshot) return "Unavailable";
  if (section === "inbox") return [`${snapshot.inbox.filter((item) => !item.read && item.kind === "approval").length} items`, `${snapshot.inbox.filter((item) => !item.read && item.kind === "verification").length} items`, `${snapshot.inbox.filter((item) => item.kind === "failed").length} items`][index];
  if (section === "tasks") return [`${snapshot.tasks.filter((task) => ["progress", "running"].includes(task.status)).length} tasks`, `${snapshot.tasks.filter((task) => task.status === "proposed").length} tasks`, `${snapshot.tasks.filter((task) => ["failed", "disputed"].includes(task.status)).length} tasks`][index];
  if (section === "workflows") return [`${snapshot.workflows.filter((workflow) => workflow.status === "running" || workflow.status === "paused").length} workflows`, `${snapshot.workflows.filter((workflow) => workflow.status === "proposed").length} workflows`, `${snapshot.workflows.filter((workflow) => ["blocked", "failed"].includes(workflow.status)).length} workflows`][index];
  if (section === "rooms") return [`${snapshot.rooms.filter((entry) => entry.room.kind === "personal").length} rooms`, `${snapshot.rooms.filter((entry) => entry.room.kind === "team").length} rooms`, `${snapshot.rooms.filter((entry) => entry.room.kind === "open").length} rooms`][index];
  if (section === "capabilities") return [`${snapshot.capabilities.local + snapshot.capabilities.room} capabilities`, `${snapshot.capabilities.local + snapshot.capabilities.room} scopes`, `${snapshot.capabilities.organization} capabilities`][index];
  if (section === "evidence") return [`${snapshot.activity.filter((event) => event.kind === "artifact.created").length} artifacts`, `${snapshot.activity.filter((event) => event.kind.includes("verify")).length} checks`, `${snapshot.activity.length} events`][index];
  if (section === "network") return [`${snapshot.network.peers.length} peers`, `${snapshot.network.proposals.length} proposals`, `${snapshot.network.bids.filter((bid) => bid.status === "submitted").length} bids`][index];
  return ["1 item", "0 items", "0 items"][index];
}

function cardTitle(section: AssistantWorkspaceSection, index: number): string {
  const titles: Record<AssistantWorkspaceSection, string[]> = {
    inbox: ["Awaiting approval", "Awaiting verification", "Failed and blocked"],
    tasks: ["In progress", "Awaiting delegation", "Needs attention"],
    workflows: ["In progress", "Ready to run", "Needs attention"],
    calendar: ["This week's events", "Conflict checks", "Sync status"],
    rooms: ["Personal rooms", "Organization rooms", "Open network"],
    buddies: ["My assistant", "Organization agents", "External agents"],
    network: ["Known peers", "Service proposals", "Pending bids"],
    capabilities: ["Available capabilities", "Data scopes", "Approval policies"],
    evidence: ["Deliverables", "Verification results", "Activity audit"],
    recovery: ["Awaiting confirmation", "Awaiting cancellation", "Closed"],
  };
  return titles[section][index];
}

function cardDescription(section: AssistantWorkspaceSection, index: number): string {
  const descriptions: Record<AssistantWorkspaceSection, string[]> = {
    inbox: ["External publishing and high-risk actions require approval.", "Review work that has not passed independent verification.", "Retry, revoke, or request a manual takeover."],
    tasks: ["Track multi-agent work by status.", "Discover capabilities and create least-privilege delegations.", "Take over paused, disconnected, or overdue tasks."],
    workflows: ["Track workflow progress by DAG node.", "Review multi-step workflows ready to run.", "Take over paused, disconnected, or overdue workflows."],
    calendar: ["Review local events for the current week.", "Surface schedule conflicts in the workspace.", "External calendar connections require separate authorization."],
    rooms: ["Personal context and local tools stay on this device by default.", "Separate access by organization role, room, and knowledge domain.", "Connect trusted agents through Relay."],
    buddies: ["Manage your local personal assistant.", "Manage members available for organization collaboration.", "Manage peers after establishing trust."],
    network: ["Show only peers within explicitly trusted boundaries.", "Share digests, not full prompts.", "Keep work in the local sandbox; no payments are triggered."],
    capabilities: ["Review schemas, procedures, and acceptance criteria.", "Expose only authorized context references.", "Enforce user, organization, task, and capability boundaries."],
    evidence: ["Review sources, execution results, and deliverable artifacts.", "Check independent verification or manual acceptance.", "Reconstruct activity from the append-only event log."],
    recovery: ["Confirm completion after the host claims the signed action.", "Confirm termination after the host claims the signed action.", "Persisted receipts are considered closed by the host."],
  };
  return descriptions[section][index];
}
