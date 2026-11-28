use std::sync::Arc;

use anyhow::Result;
use llm::LlmProvider;
use protocol::AgentEvent;
use serde::{Deserialize, Serialize};
use tokio::sync::{mpsc, Semaphore};
use tokio_util::sync::CancellationToken;
use tokio_util::task::TaskTracker;
use tools::{ToolContext, ToolRegistry};
use uuid::Uuid;

use crate::blackboard::Blackboard;
use crate::roles::{role_spec, SubagentRole};
use crate::worker::run_worker;

#[derive(Debug, Clone, Deserialize)]
pub struct SubagentTask {
    pub role: SubagentRole,
    pub task: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct SubagentReport {
    pub subagent_id: String,
    pub role: SubagentRole,
    pub ok: bool,
    pub output: String,
}

pub struct SwarmSupervisor {
    max_parallel: usize,
    pub blackboard: Arc<Blackboard>,
}

impl SwarmSupervisor {
    pub fn new(max_parallel: usize) -> Self {
        Self {
            max_parallel: max_parallel.max(1),
            blackboard: Arc::new(Blackboard::default()),
        }
    }

    pub async fn run_parallel(
        &self,
        session_id: String,
        turn_id: String,
        tasks: Vec<SubagentTask>,
        model: String,
        provider: Arc<dyn LlmProvider>,
        registry: Arc<ToolRegistry>,
        tool_ctx: ToolContext,
        event_tx: mpsc::Sender<AgentEvent>,
        cancel: CancellationToken,
    ) -> Result<Vec<SubagentReport>> {
        let sem = Arc::new(Semaphore::new(self.max_parallel));
        let tracker = TaskTracker::new();
        let (rep_tx, mut rep_rx) = mpsc::channel::<SubagentReport>(tasks.len().max(1));

        for t in tasks {
            let permit_sem = sem.clone();
            let subagent_id = Uuid::new_v4().to_string();
            let spec = role_spec(t.role);
            let session_id = session_id.clone();
            let turn_id = turn_id.clone();
            let model = model.clone();
            let provider = provider.clone();
            let registry = registry.clone();
            let tool_ctx = tool_ctx.clone();
            let blackboard = self.blackboard.clone();
            let event_tx = event_tx.clone();
            let cancel = cancel.child_token();
            let rep_tx = rep_tx.clone();

            tracker.spawn(async move {
                let _permit = permit_sem.acquire_owned().await;
                let res = run_worker(
                    session_id,
                    turn_id,
                    subagent_id.clone(),
                    spec,
                    t.task,
                    model,
                    provider,
                    registry,
                    tool_ctx,
                    blackboard,
                    event_tx,
                    cancel,
                )
                .await;

                let report = match res {
                    Ok(output) => SubagentReport {
                        subagent_id,
                        role: t.role,
                        ok: true,
                        output,
                    },
                    Err(err) => SubagentReport {
                        subagent_id,
                        role: t.role,
                        ok: false,
                        output: format!("{err:#}"),
                    },
                };
                let _ = rep_tx.send(report).await;
            });
        }

        drop(rep_tx);
        tracker.close();
        tracker.wait().await;

        let mut reports = Vec::new();
        while let Some(r) = rep_rx.recv().await {
            reports.push(r);
        }
        Ok(reports)
    }
}
