/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useCallback, useEffect, useMemo, useState } from "react";
import { localize } from "@app/nls";
import { assistantFacade, type CollaborationSnapshot } from "@/lib/agent/assistantFacade";
import { selectProjectCollaboration } from "@/lib/collaboration/collaborationProjection";
import { useProjectsStore } from "@app/state/projectsStore";
import { Select, Skeleton, SkeletonShapeBlock } from "@app/primitives";

type CollaborationMode = "personal" | "organization" | "network";

export function ProjectCollaborationTab({ projectId, projectName, onToast }: { projectId: string; projectName: string; onToast?: (message: string) => void }) {
  const [snapshot, setSnapshot] = useState<CollaborationSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [title, setTitle] = useState("");
  const [objective, setObjective] = useState("");
  const [capability, setCapability] = useState("general");
  const [mode, setMode] = useState<CollaborationMode>("personal");
  const [workflowMode, setWorkflowMode] = useState<"personal" | "organization">("personal");
  const [agentId, setAgentId] = useState("");
  const [workflowTitle, setWorkflowTitle] = useState("");
  const [workflowPrepare, setWorkflowPrepare] = useState("");
  const [workflowDeliver, setWorkflowDeliver] = useState("");
  const [workflowPrepareAgentId, setWorkflowPrepareAgentId] = useState("");
  const [workflowDeliverAgentId, setWorkflowDeliverAgentId] = useState("");
  const [workflowSubmitting, setWorkflowSubmitting] = useState(false);
  const addProjectTask = useProjectsStore((state) => state.addTask);

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      setSnapshot(await assistantFacade.snapshot());
    } catch (error) {
      onToast?.(localize("workbench.projectCollab.readFailed", "Failed to load project collaboration: {0}", String(error).replace(/^Error:\s*/u, "")));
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
  }, [projectId, refresh]);

  const projectProjection = useMemo(() => selectProjectCollaboration(snapshot, projectId), [projectId, snapshot]);
  const { tasks, workflows, grants, evidenceByTask } = projectProjection;
  const agentOptions = useMemo(() => {
    if (mode === "network") return [];
    if (mode === "personal") return snapshot?.identity ? [{ id: snapshot.identity.id, label: snapshot.identity.displayName }] : [];
    return (snapshot?.organization.members ?? [])
      .filter((member) => member.active)
      .map((member) => ({ id: member.identity.id, label: member.identity.displayName }));
  }, [mode, snapshot]);
  const workflowAgentOptions = useMemo(() => {
    if (workflowMode === "personal") return snapshot?.identity ? [{ id: snapshot.identity.id, label: snapshot.identity.displayName }] : [];
    return (snapshot?.organization.members ?? [])
      .filter((member) => member.active)
      .map((member) => ({ id: member.identity.id, label: member.identity.displayName }));
  }, [snapshot, workflowMode]);
  useEffect(() => {
    if (!agentOptions.some((agent) => agent.id === agentId)) setAgentId(agentOptions[0]?.id ?? "");
  }, [agentId, agentOptions]);
  useEffect(() => {
    if (!workflowAgentOptions.some((agent) => agent.id === workflowPrepareAgentId)) setWorkflowPrepareAgentId(workflowAgentOptions[0]?.id ?? "");
    if (!workflowAgentOptions.some((agent) => agent.id === workflowDeliverAgentId)) setWorkflowDeliverAgentId(workflowAgentOptions[0]?.id ?? "");
  }, [workflowAgentOptions, workflowPrepareAgentId, workflowDeliverAgentId]);
  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    const taskTitle = title.trim();
    const taskObjective = objective.trim();
    if (!taskTitle || !taskObjective || submitting) return;
    setSubmitting(true);
    try {
    const proposed = await assistantFacade.propose({
        mode,
        title: taskTitle,
        objective: taskObjective,
        capability: capability.trim() || "general",
        projectId,
        contextRefs: [`project:${projectId}:instructions`, `project:${projectId}:selected-resources`],
        artifactTypes: ["brief"],
        ...(agentId && mode !== "network" ? { agentRef: { type: mode === "organization" ? "organization-buddy" : "personal-buddy", id: agentId } } : {}),
        ...(mode === "network" ? { dataScopes: ["public:brief"], artifactTypes: ["brief"], expiresAt: new Date(Date.now() + 60 * 60_000).toISOString() } : {}),
      });
      addProjectTask(projectId, taskTitle, {
        scope: mode === "organization" ? "shared" : "personal",
        source: "buddy",
        collaborationTaskId: proposed.taskId,
        executionRef: proposed.executionRef,
      });
      setTitle("");
      setObjective("");
      onToast?.(
        mode === "organization"
          ? localize("workbench.projectCollab.proposedOrgTask", "Organization Buddy task proposed")
          : localize("workbench.projectCollab.proposedPersonalTask", "Personal Buddy task proposed"),
      );
      await refresh();
    } catch (error) {
      onToast?.(localize("workbench.projectCollab.submitFailed", "Project collaboration submission failed: {0}", String(error).replace(/^Error:\s*/u, "")));
    } finally {
      setSubmitting(false);
    }
  };

  const submitWorkflow = async (event: React.FormEvent) => {
    event.preventDefault();
    const titleValue = workflowTitle.trim();
    const prepareValue = workflowPrepare.trim();
    const deliverValue = workflowDeliver.trim();
    if (!titleValue || !prepareValue || !deliverValue || workflowSubmitting) return;
    setWorkflowSubmitting(true);
    try {
      await assistantFacade.proposeWorkflow({
        title: titleValue,
        mode: workflowMode,
        projectId,
        nodes: [
          { id: "prepare", title: `${titleValue} · ${localize("workbench.projectCollab.prepareNode", "Prepare")}`, objective: prepareValue, capability, projectId, ...(workflowPrepareAgentId ? { agentRef: { type: workflowMode === "organization" ? "organization-buddy" : "personal-buddy", id: workflowPrepareAgentId } } : {}) },
          { id: "deliver", title: `${titleValue} · ${localize("workbench.projectCollab.deliverNode", "Deliver")}`, objective: deliverValue, capability, projectId, dependsOn: ["prepare"], ...(workflowDeliverAgentId ? { agentRef: { type: workflowMode === "organization" ? "organization-buddy" : "personal-buddy", id: workflowDeliverAgentId } } : {}) },
        ],
      });
      setWorkflowTitle("");
      setWorkflowPrepare("");
      setWorkflowDeliver("");
      onToast?.(
        workflowMode === "organization"
          ? localize("workbench.projectCollab.proposedOrgWorkflow", "Organization Buddy workflow proposed")
          : localize("workbench.projectCollab.proposedPersonalWorkflow", "Personal Buddy workflow proposed"),
      );
      await refresh();
    } catch (error) {
      onToast?.(localize("workbench.projectCollab.workflowSubmitFailed", "Project workflow submission failed: {0}", String(error).replace(/^Error:\s*/u, "")));
    } finally {
      setWorkflowSubmitting(false);
    }
  };

  const execute = async (taskId: string, taskMode: CollaborationMode) => {
    try {
      const result = await assistantFacade.execute(taskId);
      const scopeName = taskMode === "organization"
        ? localize("workbench.projectCollab.scopeOrg", "Organization")
        : localize("workbench.projectCollab.scopePersonal", "Personal");
      const statusText = result.status === "accepted"
        ? localize("workbench.projectCollab.completedVerified", "completed and verified")
        : localize("workbench.projectCollab.executedStatus", "status {0}", result.status);
      onToast?.(localize("workbench.projectCollab.executedSummary", "{0} Buddy {1}: {2} evidence items", scopeName, statusText, result.evidenceCount));
      await refresh();
    } catch (error) {
      onToast?.(localize("workbench.projectCollab.executeTaskFailed", "Project task execution failed: {0}", String(error).replace(/^Error:\s*/u, "")));
    }
  };

  if (loading && !snapshot) {
    return (
      <div className="pd-collaboration" role="status" aria-busy="true">
        <SkeletonShapeBlock shape="panel" count={2} />
        <SkeletonShapeBlock shape="entry-list" count={4} />
      </div>
    );
  }

  return (
    <div className="pd-collaboration">
      <div className="pd-collaboration__intro">
        <div>
          <h3>{localize("workbench.projectCollab.heading", "Project Buddy Collaboration")}</h3>
          <p>{localize("workbench.projectCollab.introDesc", "Shows collaboration tasks scoped to \"{0}\"; execution, permissions, evidence, and verification run through the assistant collaboration kernel.", projectName)}</p>
        </div>
        <span className="pd-collaboration__scope">project:{projectId}</span>
      </div>

      <form className="pd-collaboration__form" onSubmit={(event) => void submit(event)}>
        <input aria-label={localize("workbench.projectCollab.taskTitleAria", "Buddy task title")} placeholder={localize("workbench.projectCollab.taskTitlePlaceholder", "Delegation title, e.g. Prepare project weekly report")} value={title} onChange={(event) => setTitle(event.target.value)} maxLength={160} />
        <textarea aria-label={localize("workbench.projectCollab.taskObjectiveAria", "Buddy task objective")} placeholder={localize("workbench.projectCollab.taskObjectivePlaceholder", "Describe project goal, constraints, and acceptance criteria")} value={objective} onChange={(event) => setObjective(event.target.value)} rows={3} maxLength={20_000} />
        <div className="pd-collaboration__form-row">
          <Select aria-label={localize("workbench.projectCollab.buddyTypeAria", "Buddy type")} value={mode} onValueChange={(val) => setMode(val as CollaborationMode)} align="left">
            <option value="personal">{localize("workbench.projectCollab.personalBuddy", "Personal Buddy")}</option>
            <option value="organization">{localize("workbench.projectCollab.orgBuddy", "Organization Buddy")}</option>
            <option value="network">{localize("workbench.projectCollab.openNetwork", "Open Network")}</option>
          </Select>
          <Select aria-label={localize("workbench.projectCollab.targetBuddyAria", "Target Buddy")} value={agentId} onValueChange={setAgentId} disabled={agentOptions.length === 0 || mode === "network"} align="left">
            <option value="">{mode === "network" ? localize("workbench.projectCollab.networkBid", "Selected by network bid") : localize("workbench.projectCollab.autoRoute", "Auto-route")}</option>
            {agentOptions.map((agent) => <option key={agent.id} value={agent.id}>{agent.label}</option>)}
          </Select>
          <Select aria-label={localize("workbench.projectCollab.buddyCapabilityAria", "Buddy capability")} value={capability} onValueChange={setCapability} align="left">
            <option value="general">{localize("workbench.projectCollab.capGeneral", "General Planning")}</option>
            <option value="research">{localize("workbench.projectCollab.capResearch", "Research")}</option>
            <option value="document">{localize("workbench.projectCollab.capDocument", "Document")}</option>
            <option value="calendar">{localize("workbench.projectCollab.capCalendar", "Calendar")}</option>
          </Select>
          <button type="submit" disabled={submitting || !title.trim() || !objective.trim()}>{submitting ? localize("workbench.projectCollab.submitting", "Submitting...") : mode === "network" ? localize("workbench.projectCollab.publishNetworkTask", "Publish Network Task") : localize("workbench.projectCollab.proposeTask", "Propose Collaboration Task")}</button>
        </div>
      </form>

      <form className="pd-collaboration__form pd-collaboration__workflow-form" onSubmit={(event) => void submitWorkflow(event)}>
        <div className="pd-collaboration__form-heading">
          <div><strong>{localize("workbench.projectCollab.workflowHeading", "Project Multi-Buddy Workflow")}</strong><p>{localize("workbench.projectCollab.workflowHint", "Project view binds to this projectId while dependencies, execution, evidence, and acceptance stay in the unified runtime.")}</p></div>
          <span>{workflowMode === "organization" ? localize("workbench.projectCollab.orgDag", "Organization DAG") : localize("workbench.projectCollab.personalDag", "Personal DAG")}</span>
        </div>
        <input aria-label={localize("workbench.projectCollab.workflowTitleAria", "Project workflow title")} placeholder={localize("workbench.projectCollab.workflowTitlePlaceholder", "Workflow title, e.g. Complete weekly report")} value={workflowTitle} onChange={(event) => setWorkflowTitle(event.target.value)} maxLength={160} />
        <div className="pd-collaboration__workflow-grid">
          <div><input aria-label={localize("workbench.projectCollab.prepareObjectiveAria", "Prepare node objective")} placeholder={localize("workbench.projectCollab.prepareObjectivePlaceholder", "Prepare node objective")} value={workflowPrepare} onChange={(event) => setWorkflowPrepare(event.target.value)} /><Select aria-label={localize("workbench.projectCollab.prepareBuddyAria", "Prepare node Buddy")} value={workflowPrepareAgentId} onValueChange={setWorkflowPrepareAgentId} disabled={workflowAgentOptions.length === 0} align="left"><option value="">{localize("workbench.projectCollab.prepareAutoRoute", "Auto-route prepare node")}</option>{workflowAgentOptions.map((agent) => <option key={agent.id} value={agent.id}>{agent.label}</option>)}</Select></div>
          <div><input aria-label={localize("workbench.projectCollab.deliverObjectiveAria", "Deliver node objective")} placeholder={localize("workbench.projectCollab.deliverObjectivePlaceholder", "Deliver node objective")} value={workflowDeliver} onChange={(event) => setWorkflowDeliver(event.target.value)} /><Select aria-label={localize("workbench.projectCollab.deliverBuddyAria", "Deliver node Buddy")} value={workflowDeliverAgentId} onValueChange={setWorkflowDeliverAgentId} disabled={workflowAgentOptions.length === 0} align="left"><option value="">{localize("workbench.projectCollab.deliverAutoRoute", "Auto-route deliver node")}</option>{workflowAgentOptions.map((agent) => <option key={agent.id} value={agent.id}>{agent.label}</option>)}</Select></div>
        </div>
        <div className="pd-collaboration__form-row">
          <Select aria-label={localize("workbench.projectCollab.workflowTypeAria", "Workflow Buddy type")} value={workflowMode} onValueChange={(val) => setWorkflowMode(val as typeof workflowMode)} align="left">
            <option value="personal">{localize("workbench.projectCollab.personalBuddy", "Personal Buddy")}</option>
            <option value="organization">{localize("workbench.projectCollab.orgBuddy", "Organization Buddy")}</option>
          </Select>
          <button type="submit" disabled={workflowSubmitting || !workflowTitle.trim() || !workflowPrepare.trim() || !workflowDeliver.trim()}>{workflowSubmitting ? localize("workbench.projectCollab.submitting", "Submitting...") : localize("workbench.projectCollab.proposeWorkflow", "Propose Project Workflow")}</button>
        </div>
      </form>

      <section className="pd-collaboration__list">
        <div className="pd-collaboration__list-head"><h3>{localize("workbench.projectCollab.tasksListHeading", "Project Collaboration Tasks")}</h3><span>{loading ? <Skeleton inline width={48} height={12} borderRadius={4} /> : `${tasks.length}`}</span></div>
        {tasks.length === 0 && !loading ? <div className="pd-empty">{localize("workbench.projectCollab.noTasks", "No Buddy collaboration tasks in this project yet.")}</div> : tasks.map((task) => {
          const executable = (task.mode === "personal" || task.mode === "organization") && ["proposed", "authorized"].includes(task.status);
          return (
            <article className="pd-collaboration__item" key={task.taskId}>
              <div>
                <strong>{task.title}</strong>
                <p>{task.mode === "network" ? localize("workbench.projectCollab.openNetworkBuddy", "Open Network Buddy") : task.mode === "organization" ? localize("workbench.projectCollab.orgBuddy", "Organization Buddy") : localize("workbench.projectCollab.personalBuddy", "Personal Buddy")}{task.agentRef ? ` · ${task.agentRef.id}` : ""} · {task.status}{task.mode === "network" ? ` · ${localize("workbench.projectCollab.requiresRoomGrant", "Requires Project Room Grant")}` : ""} · {new Date(task.updatedAt).toLocaleString()}</p>
                {task.executionRef && <div className="pd-collaboration__trace" title={localize("workbench.projectCollab.unifiedTrace", "Unified execution trace")}><span>{localize("workbench.projectCollab.execPrefix", "Execution {0}", task.executionRef.executionId)}</span>{task.executionRef.sessionId && <span>Pi {task.executionRef.sessionId}</span>}{task.executionRef.workflowId && <span>{localize("workbench.projectCollab.workflowPrefix", "Workflow {0}", task.executionRef.workflowId)}</span>}{evidenceByTask.get(task.taskId) && <span className="pd-collaboration__trace--verified">{evidenceByTask.get(task.taskId)}</span>}</div>}
              </div>
              {executable && <button type="button" onClick={() => void execute(task.taskId, task.mode ?? "personal")}>{localize("workbench.projectCollab.executeAndVerify", "Execute & Verify")}</button>}
            </article>
          );
        })}
      </section>

      <section className="pd-collaboration__list pd-collaboration__grants">
        <div className="pd-collaboration__list-head"><div><h3>{localize("workbench.projectCollab.roomGrantHeading", "Project Room Grants")}</h3><p className="pd-collaboration__list-note">{localize("workbench.projectCollab.roomGrantNote", "Cross-Buddy authorizations scoped strictly to this project's rooms, principals, capabilities, data scope, and operations.")}</p></div><span>{loading ? <Skeleton inline width={48} height={12} borderRadius={4} /> : `${grants.length}`}</span></div>
        {grants.length === 0 && !loading ? <div className="pd-empty">{localize("workbench.projectCollab.noGrants", "No cross-Buddy grants in this project.")}</div> : grants.map((grant) => <article className="pd-collaboration__item" key={grant.grantId}><div><strong>{grant.roomId}{grant.taskId ? ` · ${grant.taskId}` : ""}</strong><p>{localize("workbench.projectCollab.grantDetails", "Principals: {0} · Capabilities: {1}", grant.allowedPrincipals.join(", "), grant.allowedCapabilities.join(", ") || localize("workbench.projectCollab.unspecified", "Unspecified"))}</p><div className="pd-collaboration__trace"><span>{grant.status}</span><span>{grant.allowedOperations.join(", ")}</span><span>{localize("workbench.projectCollab.expiresPrefix", "Expires {0}", new Date(grant.expiresAt).toLocaleString())}</span></div></div>{grant.status === "active" && <button type="button" onClick={() => void assistantFacade.revokeFederatedRoomGrant(grant.grantId).then(() => refresh()).catch((error) => onToast?.(localize("workbench.projectCollab.revokeGrantFailed", "Failed to revoke grant: {0}", String(error).replace(/^Error:\s*/u, ""))))}>{localize("workbench.projectCollab.revokeGrantBtn", "Revoke Grant")}</button>}</article>)}
      </section>

      <section className="pd-collaboration__list">
        <div className="pd-collaboration__list-head"><h3>{localize("workbench.projectCollab.workflowsHeading", "Project Workflows")}</h3><span>{loading ? <Skeleton inline width={48} height={12} borderRadius={4} /> : `${workflows.length}`}</span></div>
        {workflows.length === 0 && !loading ? <div className="pd-empty">{localize("workbench.projectCollab.noWorkflows", "No multi-Buddy workflows in this project yet.")}</div> : workflows.map((workflow) => (
          <article className="pd-collaboration__item" key={workflow.workflowId}>
            <div>
              <strong>{workflow.title}</strong>
              <p>{workflow.mode === "organization" ? localize("workbench.projectCollab.orgBuddy", "Organization Buddy") : localize("workbench.projectCollab.personalBuddy", "Personal Buddy")} · {workflow.status} · {localize("workbench.projectCollab.nodeCount", "{0} nodes", workflow.nodes.length)}</p>
              <div className="pd-collaboration__trace">{workflow.nodes.map((node) => <span key={node.id}>{node.id} · {node.agentRef?.id ?? localize("workbench.projectCollab.autoRoute", "Auto-route")} · {node.status}{node.execution ? ` · ${localize("workbench.projectCollab.evidenceCount", "Evidence {0}", node.execution.evidenceCount)}` : ""}</span>)}</div>
            </div>
            {(workflow.status === "proposed" || workflow.status === "failed" || workflow.status === "blocked" || workflow.status === "rejected" || workflow.status === "paused") && <button type="button" onClick={() => void assistantFacade.executeWorkflow(workflow.workflowId).then(() => refresh()).catch((error) => onToast?.(localize("workbench.projectCollab.executeWorkflowFailed", "Project workflow execution failed: {0}", String(error).replace(/^Error:\s*/u, ""))))}>{workflow.status === "paused" ? localize("workbench.projectCollab.resume", "Resume") : localize("workbench.projectCollab.executeAndVerify", "Execute & Verify")}</button>}
          </article>
        ))}
      </section>
    </div>
  );
}
