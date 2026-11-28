use anyhow::{Context, Result};
use async_trait::async_trait;
use eventsource_stream::Eventsource;
use futures::StreamExt;
use protocol::{ContentBlock, Message, Role, TokenUsage};
use serde_json::{json, Value};
use tokio::sync::mpsc;
use tokio_util::sync::CancellationToken;

use crate::provider::{LlmProvider, LlmRequest, LlmResponse, LlmStreamEvent};
use crate::stream::ToolCallAssembler;

pub struct AnthropicProvider {
    api_key: String,
    base_url: String,
    client: reqwest::Client,
}

impl AnthropicProvider {
    pub fn new(api_key: impl Into<String>, base_url: Option<String>) -> Self {
        Self {
            api_key: api_key.into(),
            base_url: base_url
                .unwrap_or_else(|| "https://api.anthropic.com".to_string())
                .trim_end_matches('/')
                .to_string(),
            client: reqwest::Client::new(),
        }
    }

    fn map_messages(messages: &[Message]) -> Vec<Value> {
        let mut out = Vec::new();
        for msg in messages {
            match msg.role {
                Role::System => {}
                Role::User => {
                    out.push(json!({ "role": "user", "content": msg.plain_text() }));
                }
                Role::Assistant => {
                    let mut blocks = Vec::new();
                    for b in &msg.content {
                        match b {
                            ContentBlock::Text { text } => {
                                blocks.push(json!({ "type": "text", "text": text }));
                            }
                            ContentBlock::ToolUse { id, name, input } => {
                                blocks.push(json!({
                                    "type": "tool_use",
                                    "id": id,
                                    "name": name,
                                    "input": input,
                                }));
                            }
                            _ => {}
                        }
                    }
                    if !blocks.is_empty() {
                        out.push(json!({ "role": "assistant", "content": blocks }));
                    }
                }
                Role::Tool => {
                    let mut blocks = Vec::new();
                    for b in &msg.content {
                        if let ContentBlock::ToolResult {
                            tool_use_id,
                            content,
                            is_error,
                        } = b
                        {
                            blocks.push(json!({
                                "type": "tool_result",
                                "tool_use_id": tool_use_id,
                                "content": content,
                                "is_error": is_error,
                            }));
                        }
                    }
                    if !blocks.is_empty() {
                        out.push(json!({ "role": "user", "content": blocks }));
                    }
                }
            }
        }
        out
    }
}

#[async_trait]
impl LlmProvider for AnthropicProvider {
    fn id(&self) -> &str {
        "anthropic"
    }

    async fn stream_chat(
        &self,
        req: LlmRequest,
        tx: mpsc::Sender<LlmStreamEvent>,
        cancel: CancellationToken,
    ) -> Result<LlmResponse> {
        let tools: Vec<Value> = req
            .tools
            .iter()
            .map(|t| {
                json!({
                    "name": t.name,
                    "description": t.description,
                    "input_schema": t.input_schema,
                })
            })
            .collect();

        let system_val = if req.enable_prompt_cache {
            json!([{
                "type": "text",
                "text": req.system_prompt,
                "cache_control": { "type": "ephemeral" }
            }])
        } else {
            json!(req.system_prompt)
        };

        let mut body = json!({
            "model": req.model,
            "max_tokens": req.max_output_tokens,
            "system": system_val,
            "messages": Self::map_messages(&req.messages),
            "stream": true,
        });
        if !tools.is_empty() {
            body["tools"] = Value::Array(tools);
        }

        let url = format!("{}/v1/messages", self.base_url);
        let resp = self
            .client
            .post(&url)
            .header("x-api-key", &self.api_key)
            .header("anthropic-version", "2023-06-01")
            .json(&body)
            .send()
            .await
            .context("Anthropic request failed")?;

        if !resp.status().is_success() {
            let status = resp.status();
            let err_body = resp.text().await.unwrap_or_default();
            anyhow::bail!("Anthropic HTTP {}: {}", status, err_body);
        }

        let mut stream = resp.bytes_stream().eventsource();
        let mut full_text = String::new();
        let mut full_thinking = String::new();
        let mut assembler = ToolCallAssembler::default();
        let mut usage = TokenUsage::default();
        let mut stop_reason = "end_turn".to_string();

        loop {
            tokio::select! {
                _ = cancel.cancelled() => {
                    stop_reason = "cancelled".to_string();
                    break;
                }
                next = stream.next() => {
                    let Some(item) = next else { break; };
                    let ev = match item {
                        Ok(ev) => ev,
                        Err(err) => anyhow::bail!("Anthropic SSE error: {err}"),
                    };
                    let Ok(parsed) = serde_json::from_str::<Value>(&ev.data) else {
                        continue;
                    };
                    match ev.event.as_str() {
                        "message_start" => {
                            if let Some(u) = parsed.get("message").and_then(|m| m.get("usage")) {
                                usage.input_tokens = u.get("input_tokens").and_then(|v| v.as_u64()).unwrap_or(0);
                                usage.cache_read_tokens = u.get("cache_read_input_tokens").and_then(|v| v.as_u64()).unwrap_or(0);
                                usage.cache_write_tokens = u.get("cache_creation_input_tokens").and_then(|v| v.as_u64()).unwrap_or(0);
                            }
                        }
                        "content_block_start" => {
                            let idx = parsed.get("index").and_then(|v| v.as_u64()).unwrap_or(0) as usize;
                            if let Some(cb) = parsed.get("content_block") {
                                if cb.get("type").and_then(|v| v.as_str()) == Some("tool_use") {
                                    let id = cb.get("id").and_then(|v| v.as_str());
                                    let name = cb.get("name").and_then(|v| v.as_str());
                                    assembler.push_delta(idx, id, name, None);
                                }
                            }
                        }
                        "content_block_delta" => {
                            let idx = parsed.get("index").and_then(|v| v.as_u64()).unwrap_or(0) as usize;
                            if let Some(delta) = parsed.get("delta") {
                                match delta.get("type").and_then(|v| v.as_str()) {
                                    Some("text_delta") => {
                                        if let Some(t) = delta.get("text").and_then(|v| v.as_str()) {
                                            full_text.push_str(t);
                                            let _ = tx.send(LlmStreamEvent::TextDelta(t.to_string())).await;
                                        }
                                    }
                                    Some("thinking_delta") => {
                                        if let Some(t) = delta.get("thinking").and_then(|v| v.as_str()) {
                                            full_thinking.push_str(t);
                                            let _ = tx.send(LlmStreamEvent::ThinkingDelta(t.to_string())).await;
                                        }
                                    }
                                    Some("input_json_delta") => {
                                        if let Some(p) = delta.get("partial_json").and_then(|v| v.as_str()) {
                                            assembler.push_delta(idx, None, None, Some(p));
                                        }
                                    }
                                    _ => {}
                                }
                            }
                        }
                        "message_delta" => {
                            if let Some(sr) = parsed.get("delta").and_then(|d| d.get("stop_reason")).and_then(|v| v.as_str()) {
                                stop_reason = sr.to_string();
                            }
                            if let Some(u) = parsed.get("usage") {
                                usage.output_tokens = u.get("output_tokens").and_then(|v| v.as_u64()).unwrap_or(usage.output_tokens);
                            }
                        }
                        "message_stop" => break,
                        _ => {}
                    }
                }
            }
        }

        let _ = tx.send(LlmStreamEvent::Usage(usage.clone())).await;
        let tool_calls = assembler.finish();
        for tc in &tool_calls {
            let _ = tx.send(LlmStreamEvent::ToolCallComplete(tc.clone())).await;
        }
        let _ = tx
            .send(LlmStreamEvent::Done {
                stop_reason: stop_reason.clone(),
            })
            .await;

        Ok(LlmResponse {
            text: full_text,
            thinking: if full_thinking.is_empty() {
                None
            } else {
                Some(full_thinking)
            },
            tool_calls,
            usage,
            stop_reason,
        })
    }
}
