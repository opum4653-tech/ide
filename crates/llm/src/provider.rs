use anyhow::Result;
use async_trait::async_trait;
use protocol::{Message, TokenUsage, ToolCall, ToolDefinition};
use tokio::sync::mpsc;
use tokio_util::sync::CancellationToken;

#[derive(Debug, Clone)]
pub struct LlmRequest {
    pub model: String,
    pub system_prompt: String,
    pub messages: Vec<Message>,
    pub tools: Vec<ToolDefinition>,
    pub max_output_tokens: u64,
    pub enable_prompt_cache: bool,
}

#[derive(Debug, Clone)]
pub enum LlmStreamEvent {
    TextDelta(String),
    ThinkingDelta(String),
    ToolCallComplete(ToolCall),
    Usage(TokenUsage),
    Done { stop_reason: String },
}

#[derive(Debug, Clone)]
pub struct LlmResponse {
    pub text: String,
    pub thinking: Option<String>,
    pub tool_calls: Vec<ToolCall>,
    pub usage: TokenUsage,
    pub stop_reason: String,
}

#[async_trait]
pub trait LlmProvider: Send + Sync {
    fn id(&self) -> &str;

    async fn stream_chat(
        &self,
        req: LlmRequest,
        tx: mpsc::Sender<LlmStreamEvent>,
        cancel: CancellationToken,
    ) -> Result<LlmResponse>;
}
