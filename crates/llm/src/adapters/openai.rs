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

pub struct OpenAiProvider {
    api_key: String,
    base_url: String,
    client: reqwest::Client,
}

impl OpenAiProvider {
    pub fn new(api_key: impl Into<String>, base_url: impl Into<String>) -> Self {
        Self {
            api_key: api_key.into(),
            base_url: base_url.into().trim_end_matches('/').to_string(),
            client: reqwest::Client::new(),
        }
    }

    fn map_messages(system_prompt: &str, messages: &[Message]) -> Vec<Value> {
        let mut out = Vec::new();
        if !system_prompt.trim().is_empty() {
            out.push(json!({ "role": "system", "content": system_prompt }));
        }
        for msg in messages {
            match msg.role {
                Role::System => {
                    out.push(json!({ "role": "system", "content": msg.plain_text() }));
                }
                Role::User => {
                    out.push(json!({ "role": "user", "content": msg.plain_text() }));
                }
                Role::Assistant => {
                    let mut text_parts = Vec::new();
                    let mut tool_calls = Vec::new();
                    for block in &msg.content {
                        match block {
                            ContentBlock::Text { text } => text_parts.push(text.clone()),
                            ContentBlock::ToolUse { id, name, input } => {
                                tool_calls.push(json!({
                                    "id": id,
                                    "type": "function",
                                    "function": {
                                        "name": name,
                                        "arguments": input.to_string(),
                                    }
                                }));
                            }
                            _ => {}
                        }
                    }
                    let mut obj = json!({
                        "role": "assistant",
                        "content": if text_parts.is_empty() { Value::Null } else { Value::String(text_parts.join("\n")) }
                    });
                    if !tool_calls.is_empty() {
                        obj["tool_calls"] = Value::Array(tool_calls);
                    }
                    out.push(obj);
                }
                Role::Tool => {
                    for block in &msg.content {
                        if let ContentBlock::ToolResult {
                            tool_use_id,
                            content,
                            ..
                        } = block
                        {
                            out.push(json!({
                                "role": "tool",
                                "tool_call_id": tool_use_id,
                                "content": content,
                            }));
                        }
                    }
                }
            }
        }
        out
    }
}

#[async_trait]
impl LlmProvider for OpenAiProvider {
    fn id(&self) -> &str {
        "openai"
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
                    "type": "function",
                    "function": {
                        "name": t.name,
                        "description": t.description,
                        "parameters": t.input_schema,
                    }
                })
            })
            .collect();

        let mut body = json!({
            "model": req.model,
            "messages": Self::map_messages(&req.system_prompt, &req.messages),
            "max_tokens": req.max_output_tokens,
            "stream": true,
            "stream_options": { "include_usage": true },
        });
        if !tools.is_empty() {
            body["tools"] = Value::Array(tools);
        }

        let url = format!("{}/chat/completions", self.base_url);
        let mut builder = self.client.post(&url).json(&body);
        if !self.api_key.is_empty() {
            builder = builder.bearer_auth(&self.api_key);
        }

        let resp = builder.send().await.context("OpenAI request failed")?;
        if !resp.status().is_success() {
            let status = resp.status();
            let err_body = resp.text().await.unwrap_or_default();
            anyhow::bail!("OpenAI HTTP {}: {}", status, err_body);
        }

        let mut stream = resp.bytes_stream().eventsource();
        let mut full_text = String::new();
        let mut full_thinking = String::new();
        let mut assembler = ToolCallAssembler::default();
        let mut usage = TokenUsage::default();
        let mut stop_reason = "stop".to_string();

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
                        Err(err) => anyhow::bail!("SSE stream error: {err}"),
                    };
                    if ev.data == "[DONE]" {
                        break;
                    }
                    let Ok(parsed) = serde_json::from_str::<Value>(&ev.data) else {
                        continue;
                    };
                    if let Some(u) = parsed.get("usage") {
                        usage.input_tokens = u.get("prompt_tokens").and_then(|v| v.as_u64()).unwrap_or(usage.input_tokens);
                        usage.output_tokens = u.get("completion_tokens").and_then(|v| v.as_u64()).unwrap_or(usage.output_tokens);
                        let _ = tx.send(LlmStreamEvent::Usage(usage.clone())).await;
                    }
                    if let Some(choice) = parsed.get("choices").and_then(|c| c.get(0)) {
                        if let Some(fr) = choice.get("finish_reason").and_then(|v| v.as_str()) {
                            stop_reason = fr.to_string();
                        }
                        if let Some(delta) = choice.get("delta") {
                            if let Some(rc) = delta.get("reasoning_content").and_then(|v| v.as_str()) {
                                full_thinking.push_str(rc);
                                let _ = tx.send(LlmStreamEvent::ThinkingDelta(rc.to_string())).await;
                            }
                            if let Some(content) = delta.get("content").and_then(|v| v.as_str()) {
                                full_text.push_str(content);
                                let _ = tx.send(LlmStreamEvent::TextDelta(content.to_string())).await;
                            }
                            if let Some(tcs) = delta.get("tool_calls").and_then(|v| v.as_array()) {
                                for tc in tcs {
                                    let idx = tc.get("index").and_then(|v| v.as_u64()).unwrap_or(0) as usize;
                                    let id = tc.get("id").and_then(|v| v.as_str());
                                    let func = tc.get("function");
                                    let name = func.and_then(|f| f.get("name")).and_then(|v| v.as_str());
                                    let args = func.and_then(|f| f.get("arguments")).and_then(|v| v.as_str());
                                    assembler.push_delta(idx, id, name, args);
                                }
                            }
                        }
                    }
                }
            }
        }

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
