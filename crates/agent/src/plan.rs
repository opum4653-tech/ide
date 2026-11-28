use std::sync::Arc;

use anyhow::Result;
use async_trait::async_trait;
use parking_lot::Mutex;
use schemars::{schema_for, JsonSchema};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use tools::{Tool, ToolContext};

#[derive(Debug, Clone, Serialize, Deserialize, JsonSchema)]
pub struct PlanStep {
    pub id: usize,
    pub title: String,
    pub status: String,
}

#[derive(Default)]
pub struct PlanBoard {
    steps: Mutex<Vec<PlanStep>>,
    notes: Mutex<Vec<String>>,
}

#[derive(Debug, Deserialize, JsonSchema)]
pub struct ManagePlanInput {
    #[serde(default)]
    pub steps: Option<Vec<PlanStep>>,
    #[serde(default)]
    pub note: Option<String>,
}

pub struct ManagePlanTool {
    pub board: Arc<PlanBoard>,
}

#[async_trait]
impl Tool for ManagePlanTool {
    fn name(&self) -> &str {
        "manage_plan"
    }

    fn description(&self) -> &str {
        "Update or inspect the current execution plan steps and scratchpad notes."
    }

    fn input_schema(&self) -> Value {
        serde_json::to_value(schema_for!(ManagePlanInput)).unwrap_or_default()
    }

    async fn execute(&self, _ctx: &ToolContext, input: Value) -> Result<String> {
        let args: ManagePlanInput = serde_json::from_value(input).unwrap_or(ManagePlanInput {
            steps: None,
            note: None,
        });
        if let Some(new_steps) = args.steps {
            *self.board.steps.lock() = new_steps;
        }
        if let Some(note) = args.note {
            self.board.notes.lock().push(note);
        }
        let snapshot = serde_json::json!({
            "steps": *self.board.steps.lock(),
            "notes": *self.board.notes.lock(),
        });
        Ok(serde_json::to_string_pretty(&snapshot)?)
    }
}
