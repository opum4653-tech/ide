use anyhow::{Context, Result};
use async_trait::async_trait;
use eventsource_stream::Eventsource;
use futures::StreamExt;
use protocol::{Role, TokenUsage, ToolCall};
use serde_json::{json, Value};
use tokio::sync::mpsc;
use tokio_util::sync::CancellationToken;
use uuid::Uuid;

use crate::provider::{LlmProvider, LlmRequest, LlmResponse, LlmStreamEvent};

pub struct GeminiProvider {
    api_key: String,
    base_url: String,
    client: reqwest::Client,
}

impl GeminiProvider {
    pub fn new(api_key: impl Into<String>, base_url: Option<String>) -> Self {
        Self {
            api_key: api_key.into(),
            base_url: base_url
                .unwrap_or_else(|| "https://generativelanguage.googleapis.com/v1beta".to_string())
                .trim_end_matches('/')
                .to_string(),
            client: reqwest::Client::new(),
        }
    }
}

#[async_trait]
impl LlmProvider for GeminiProvider {
    fn id(&self) -> &str {
        "gemini"
    }

    async fn stream_chat(
        &self,
        req: LlmRequest,
        tx: mpsc::Sender<LlmStreamEvent>,
        cancel: CancellationToken,
    ) -> Result<LlmResponse> {
        let contents: Vec<Value> = req
            .messages
            .iter()
            .filter(|m| m.role != Role::System)
            .map(|m| {
                let role = match m.role {
                    Role::Assistant => "model",
                    _ => "user",
                };
                json!({
                    "role": role,
                    "parts": [{ "text": m.plain_text() }]
                })
            })
            .collect();

        let mut body = json!({
            "contents": contents,
            "generationConfig": {
                "maxOutputTokens": req.max_output_tokens,
            }
        });
        if !req.system_prompt.trim().is_empty() {
            body["systemInstruction"] = json!({ "parts": [{ "text": req.system_prompt }] });
        }
        if !req.tools.is_empty() {
            let decls: Vec<Value> = req
                .tools
                .iter()
                .map(|t| {
                    json!({
                        "name": t.name,
                        "description": t.description,
                        "parameters": t.input_schema,
                    })
                })
                .collect();
            body["tools"] = json!([{ "functionDeclarations": decls }]);
        }

        let url = format!(
            "{}/models/{}:streamGenerateContent?alt=sse&key={}",
            self.base_url, req.model, self.api_key
        );
        let resp = self
            .client
            .post(&url)
            .json(&body)
            .send()
            .await
            .context("Gemini request failed")?;
        if !resp.status().is_success() {
            let status = resp.status();
            let err_body = resp.text().await.unwrap_or_default();
            anyhow::bail!("Gemini HTTP {}: {}", status, err_body);
        }

        let mut stream = resp.bytes_stream().eventsource();
        let mut full_text = String::new();
        let mut tool_calls = Vec::new();
        let mut usage = TokenUsage::default();
        let mut stop_reason = "STOP".to_string();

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
                        Err(err) => anyhow::bail!("Gemini SSE error: {err}"),
                    };
                    let Ok(parsed) = serde_json::from_str::<Value>(&ev.data) else {
                        continue;
                    };
                    if let Some(um) = parsed.get("usageMetadata") {
                        usage.input_tokens = um.get("promptTokenCount").and_then(|v| v.as_u64()).unwrap_or(usage.input_tokens);
                        usage.output_tokens = um.get("candidatesTokenCount").and_then(|v| v.as_u64()).unwrap_or(usage.output_tokens);
                    }
                    if let Some(cand) = parsed.get("candidates").and_then(|c| c.get(0)) {
                        if let Some(fr) = cand.get("finishReason").and_then(|v| v.as_str()) {
                            stop_reason = fr.to_string();
                        }
                        if let Some(parts) = cand.get("content").and_then(|c| c.get("parts")).and_then(|p| p.as_array()) {
                            for p in parts {
                                if let Some(t) = p.get("text").and_then(|v| v.as_str()) {
                                    full_text.push_str(t);
                                    let _ = tx.send(LlmStreamEvent::TextDelta(t.to_string())).await;
                                }
                                if let Some(fc) = p.get("functionCall") {
                                    if let Some(name) = fc.get("name").and_then(|v| v.as_str()) {
                                        let tc = ToolCall {
                                            id: Uuid::new_v4().to_string(),
                                            name: name.to_string(),
                                            input: fc.get("args").cloned().unwrap_or_else(|| json!({})),
                                        };
                                        let _ = tx.send(LlmStreamEvent::ToolCallComplete(tc.clone())).await;
                                        tool_calls.push(tc);
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }

        let _ = tx.send(LlmStreamEvent::Usage(usage.clone())).await;
        let _ = tx
            .send(LlmStreamEvent::Done {
                stop_reason: stop_reason.clone(),
            })
            .await;

        Ok(LlmResponse {
            text: full_text,
            thinking: None,
            tool_calls,
            usage,
            stop_reason,
        })
    }
}
