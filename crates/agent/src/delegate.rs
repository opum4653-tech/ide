use std::sync::Arc;

use anyhow::Result;
use async_trait::async_trait;
use llm::LlmProvider;
use protocol::AgentEvent;
use schemars::{schema_for, JsonSchema};
use serde::Deserialize;
use serde_json::Value;
use subagents::{SubagentRole, SubagentTask, SwarmSupervisor};
use tokio::sync::mpsc;
use tools::{Tool, ToolContext, ToolRegistry};

#[derive(Debug, Deserialize, JsonSchema)]
pub struct DelegateTaskItem {
    pub role: SubagentRole,
    pub task: String,
}

#[derive(Debug, Deserialize, JsonSchema)]
pub struct DelegateInput {
    pub tasks: Vec<DelegateTaskItem>,
}

pub struct DelegateSubagentsTool {
    pub session_id: String,
    pub turn_id: String,
    pub model: String,
    pub provider: Arc<dyn LlmProvider>,
    pub registry: Arc<ToolRegistry>,
    pub supervisor: Arc<SwarmSupervisor>,
    pub event_tx: mpsc::Sender<AgentEvent>,
}

#[async_trait]
impl Tool for DelegateSubagentsTool {
    fn name(&self) -> &str {
        "delegate_subagents"
    }

    fn description(&self) -> &str {
        "Launch one or more specialist sub-agents in parallel (explorer, coder, terminal, reviewer, planner) and return their summarized findings."
    }

    fn input_schema(&self) -> Value {
        serde_json::to_value(schema_for!(DelegateInput)).unwrap_or_default()
    }

    async fn execute(&self, ctx: &ToolContext, input: Value) -> Result<String> {
        let args: DelegateInput = serde_json::from_value(input)?;
        let tasks: Vec<SubagentTask> = args
            .tasks
            .into_iter()
            .map(|t| SubagentTask {
                role: t.role,
                task: t.task,
            })
            .collect();

        let reports = self
            .supervisor
            .run_parallel(
                self.session_id.clone(),
                self.turn_id.clone(),
                tasks,
                self.model.clone(),
                self.provider.clone(),
                self.registry.clone(),
                ctx.clone(),
                self.event_tx.clone(),
                ctx.cancel.clone(),
            )
            .await?;

        Ok(serde_json::to_string_pretty(&reports)?)
    }
}
