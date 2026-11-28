use serde::{Deserialize, Serialize};
use serde_json::Value;

use crate::approvals::ApprovalRequest;
use crate::messages::TokenUsage;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum SubagentStatus {
    Queued,
    Running,
    WaitingApproval,
    Completed,
    Failed,
    Cancelled,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum AgentEvent {
    TurnStarted {
        session_id: String,
        turn_id: String,
    },
    TextDelta {
        session_id: String,
        turn_id: String,
        delta: String,
    },
    ThinkingDelta {
        session_id: String,
        turn_id: String,
        delta: String,
    },
    ToolCallStart {
        session_id: String,
        turn_id: String,
        tool_call_id: String,
        tool_name: String,
        input: Value,
        #[serde(skip_serializing_if = "Option::is_none")]
        subagent_id: Option<String>,
    },
    ToolCallProgress {
        session_id: String,
        tool_call_id: String,
        chunk: String,
    },
    ToolCallEnd {
        session_id: String,
        turn_id: String,
        tool_call_id: String,
        tool_name: String,
        output: String,
        is_error: bool,
        duration_ms: u64,
    },
    SubagentUpdate {
        session_id: String,
        subagent_id: String,
        role: String,
        task: String,
        status: SubagentStatus,
        #[serde(skip_serializing_if = "Option::is_none")]
        summary: Option<String>,
    },
    ApprovalRequested {
        session_id: String,
        request: ApprovalRequest,
    },
    CompactionTriggered {
        session_id: String,
        before_tokens: u64,
        after_tokens: u64,
    },
    TurnCompleted {
        session_id: String,
        turn_id: String,
        usage: TokenUsage,
        stop_reason: String,
    },
    TurnError {
        session_id: String,
        turn_id: String,
        error: String,
    },
}
