use std::sync::Arc;
use std::time::Instant;

use anyhow::Result;
use llm::{LlmProvider, LlmRequest};
use protocol::{AgentEvent, ContentBlock, Message, Role, SubagentStatus};
use tokio::sync::mpsc;
use tokio_util::sync::CancellationToken;
use tools::{ToolContext, ToolRegistry};

use crate::blackboard::Blackboard;
use crate::roles::SubagentRoleSpec;

pub async fn run_worker(
    session_id: String,
    turn_id: String,
    subagent_id: String,
    spec: SubagentRoleSpec,
    task: String,
    model: String,
    provider: Arc<dyn LlmProvider>,
    registry: Arc<ToolRegistry>,
    tool_ctx: ToolContext,
    blackboard: Arc<Blackboard>,
    event_tx: mpsc::Sender<AgentEvent>,
    cancel: CancellationToken,
) -> Result<String> {
    let _ = event_tx
        .send(AgentEvent::SubagentUpdate {
            session_id: session_id.clone(),
            subagent_id: subagent_id.clone(),
            role: spec.name.to_string(),
            task: task.clone(),
            status: SubagentStatus::Running,
            summary: None,
        })
        .await;

    let allowed: Vec<String> = spec.allowed_tools.iter().map(|s| s.to_string()).collect();
    let tool_defs = registry.definitions(Some(&allowed));

    let board_notes = blackboard.dump_summary();
    let initial_prompt = if board_notes.is_empty() {
        task.clone()
    } else {
        format!("{task}\n\n[Shared Blackboard]\n{board_notes}")
    };

    let mut messages = vec![Message::text(Role::User, initial_prompt)];
    let mut final_answer = String::new();

    for _step in 0..spec.max_steps {
        if cancel.is_cancelled() {
            let _ = event_tx
                .send(AgentEvent::SubagentUpdate {
                    session_id,
                    subagent_id,
                    role: spec.name.to_string(),
                    task,
                    status: SubagentStatus::Cancelled,
                    summary: Some("Cancelled".to_string()),
                })
                .await;
            anyhow::bail!("subagent cancelled");
        }

        let (llm_tx, mut llm_rx) = mpsc::channel(64);
        let req = LlmRequest {
            model: model.clone(),
            system_prompt: spec.system_prompt.to_string(),
            messages: messages.clone(),
            tools: tool_defs.clone(),
            max_output_tokens: 4096,
            enable_prompt_cache: true,
        };

        let drain_task = tokio::spawn(async move {
            while let Some(_ev) = llm_rx.recv().await {}
        });

        let resp = provider.stream_chat(req, llm_tx, cancel.clone()).await?;
        let _ = drain_task.await;

        let mut assistant_blocks = Vec::new();
        if !resp.text.is_empty() {
            final_answer = resp.text.clone();
            assistant_blocks.push(ContentBlock::Text {
                text: resp.text.clone(),
            });
        }
        for tc in &resp.tool_calls {
            assistant_blocks.push(ContentBlock::ToolUse {
                id: tc.id.clone(),
                name: tc.name.clone(),
                input: tc.input.clone(),
            });
        }
        messages.push(Message {
            id: uuid::Uuid::new_v4(),
            role: Role::Assistant,
            content: assistant_blocks,
            created_at: chrono::Utc::now(),
        });

        if resp.tool_calls.is_empty() {
            break;
        }

        let mut tool_results = Vec::new();
        for tc in resp.tool_calls {
            let start = Instant::now();
            let _ = event_tx
                .send(AgentEvent::ToolCallStart {
                    session_id: session_id.clone(),
                    turn_id: turn_id.clone(),
                    tool_call_id: tc.id.clone(),
                    tool_name: tc.name.clone(),
                    input: tc.input.clone(),
                    subagent_id: Some(subagent_id.clone()),
                })
                .await;

            let (output, is_error) = if !allowed.iter().any(|a| a == &tc.name) {
                (format!("Tool '{}' not allowed for role {}", tc.name, spec.name), true)
            } else if let Some(tool) = registry.get(&tc.name) {
                match tool.execute(&tool_ctx, tc.input.clone()).await {
                    Ok(out) => (out, false),
                    Err(err) => (format!("Error: {err:#}"), true),
                }
            } else {
                (format!("Unknown tool: {}", tc.name), true)
            };

            let _ = event_tx
                .send(AgentEvent::ToolCallEnd {
                    session_id: session_id.clone(),
                    turn_id: turn_id.clone(),
                    tool_call_id: tc.id.clone(),
                    tool_name: tc.name.clone(),
                    output: output.clone(),
                    is_error,
                    duration_ms: start.elapsed().as_millis() as u64,
                })
                .await;

            tool_results.push(ContentBlock::ToolResult {
                tool_use_id: tc.id,
                content: output,
                is_error,
            });
        }

        messages.push(Message {
            id: uuid::Uuid::new_v4(),
            role: Role::Tool,
            content: tool_results,
            created_at: chrono::Utc::now(),
        });
    }

    blackboard.post(format!("{}:{}", spec.name, subagent_id), &final_answer);
    let _ = event_tx
        .send(AgentEvent::SubagentUpdate {
            session_id,
            subagent_id,
            role: spec.name.to_string(),
            task,
            status: SubagentStatus::Completed,
            summary: Some(final_answer.chars().take(240).collect()),
        })
        .await;

    Ok(final_answer)
}
