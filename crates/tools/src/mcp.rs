use std::process::Stdio;

use anyhow::{bail, Result};
use async_trait::async_trait;
use protocol::ApprovalKind;
use schemars::{schema_for, JsonSchema};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader};
use tokio::process::Command;

use crate::base::{Tool, ToolContext};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct McpServerSpec {
    pub name: String,
    pub command: String,
    pub args: Vec<String>,
}

/// Lightweight stdio JSON-RPC 2.0 MCP client for calling external MCP server tools.
pub async fn call_stdio_mcp_tool(
    spec: &McpServerSpec,
    tool_name: &str,
    arguments: Value,
) -> Result<Value> {
    let mut child = Command::new(&spec.command)
        .args(&spec.args)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()?;

    let mut stdin = child.stdin.take().ok_or_else(|| anyhow::anyhow!("no mcp stdin"))?;
    let stdout = child.stdout.take().ok_or_else(|| anyhow::anyhow!("no mcp stdout"))?;
    let mut reader = BufReader::new(stdout).lines();

    let init_req = json!({
        "jsonrpc": "2.0",
        "id": 1,
        "method": "initialize",
        "params": {
            "protocolVersion": "2024-11-05",
            "capabilities": {},
            "clientInfo": { "name": "agent", "version": "0.1.0" }
        }
    });
    stdin.write_all(format!("{init_req}\n").as_bytes()).await?;
    let _ = reader.next_line().await?;

    let call_req = json!({
        "jsonrpc": "2.0",
        "id": 2,
        "method": "tools/call",
        "params": {
            "name": tool_name,
            "arguments": arguments
        }
    });
    stdin.write_all(format!("{call_req}\n").as_bytes()).await?;
    stdin.flush().await?;

    let response_line = reader
        .next_line()
        .await?
        .ok_or_else(|| anyhow::anyhow!("mcp server closed stdout before responding"))?;
    let _ = child.kill().await;

    let parsed: Value = serde_json::from_str(&response_line)?;
    if let Some(err) = parsed.get("error") {
        bail!("MCP error: {err}");
    }
    Ok(parsed.get("result").cloned().unwrap_or(Value::Null))
}

#[derive(Debug, Deserialize, JsonSchema)]
pub struct McpCallInput {
    pub command: String,
    #[serde(default)]
    pub args: Vec<String>,
    pub tool_name: String,
    #[serde(default)]
    pub arguments: Value,
}

pub struct McpCallTool;

#[async_trait]
impl Tool for McpCallTool {
    fn name(&self) -> &str {
        "mcp_call"
    }
    fn description(&self) -> &str {
        "Invoke an external stdio MCP server tool and return the JSON result."
    }
    fn input_schema(&self) -> Value {
        serde_json::to_value(schema_for!(McpCallInput)).unwrap_or_default()
    }
    fn approval_kind(&self) -> Option<ApprovalKind> {
        Some(ApprovalKind::McpTool)
    }

    async fn execute(&self, _ctx: &ToolContext, input: Value) -> Result<String> {
        let args: McpCallInput = serde_json::from_value(input)?;
        let spec = McpServerSpec {
            name: args.command.clone(),
            command: args.command,
            args: args.args,
        };
        let res = call_stdio_mcp_tool(&spec, &args.tool_name, args.arguments).await?;
        Ok(serde_json::to_string_pretty(&res)?)
    }
}
