use std::time::Duration;

use anyhow::{bail, Result};
use async_trait::async_trait;
use protocol::ApprovalKind;
use schemars::{schema_for, JsonSchema};
use serde::Deserialize;
use serde_json::Value;

use crate::base::{Tool, ToolContext};
use crate::truncator::truncate_output;

#[derive(Debug, Deserialize, JsonSchema)]
pub struct WebFetchInput {
    pub url: String,
}

pub struct WebFetchTool;

#[async_trait]
impl Tool for WebFetchTool {
    fn name(&self) -> &str {
        "web_fetch"
    }

    fn description(&self) -> &str {
        "Fetch documentation or API text from an HTTPS URL with secret redaction and size limits."
    }

    fn input_schema(&self) -> Value {
        serde_json::to_value(schema_for!(WebFetchInput)).unwrap_or_default()
    }

    fn approval_kind(&self) -> Option<ApprovalKind> {
        Some(ApprovalKind::NetworkAccess)
    }

    async fn execute(&self, _ctx: &ToolContext, input: Value) -> Result<String> {
        let args: WebFetchInput = serde_json::from_value(input)?;
        if !args.url.starts_with("https://") && !args.url.starts_with("http://") {
            bail!("only http/https URLs are supported");
        }
        let client = reqwest::Client::builder()
            .timeout(Duration::from_secs(20))
            .build()?;
        let resp = client.get(&args.url).send().await?;
        let status = resp.status();
        let body = resp.text().await?;
        let stripped = strip_html_tags(&body);
        let redacted = security::redact_secrets(&stripped);
        Ok(format!(
            "HTTP {}\n{}",
            status,
            truncate_output(&redacted, 16_000)
        ))
    }
}

fn strip_html_tags(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    let mut in_tag = false;
    for ch in input.chars() {
        match ch {
            '<' => in_tag = true,
            '>' => {
                in_tag = false;
                out.push(' ');
            }
            _ if !in_tag => out.push(ch),
            _ => {}
        }
    }
    out.split_whitespace().collect::<Vec<_>>().join(" ")
}
