use std::io::Read;

use anyhow::Result;
use async_trait::async_trait;
use portable_pty::{native_pty_system, CommandBuilder, PtySize};
use protocol::ApprovalKind;
use schemars::{schema_for, JsonSchema};
use serde::Deserialize;
use serde_json::Value;

use crate::base::{Tool, ToolContext};
use crate::truncator::truncate_output;

#[derive(Debug, Deserialize, JsonSchema)]
pub struct PtyRunInput {
    pub command: String,
    #[serde(default)]
    pub args: Vec<String>,
}

pub struct PtyRunTool;

#[async_trait]
impl Tool for PtyRunTool {
    fn name(&self) -> &str {
        "pty_run"
    }

    fn description(&self) -> &str {
        "Run a command attached to a real pseudo-terminal (ConPTY/PTY) for rich compiler or CLI output."
    }

    fn input_schema(&self) -> Value {
        serde_json::to_value(schema_for!(PtyRunInput)).unwrap_or_default()
    }

    fn approval_kind(&self) -> Option<ApprovalKind> {
        Some(ApprovalKind::ShellExec)
    }

    async fn execute(&self, ctx: &ToolContext, input: Value) -> Result<String> {
        let args: PtyRunInput = serde_json::from_value(input)?;
        let ws = ctx.workspace_root.clone();
        let output = tokio::task::spawn_blocking(move || -> Result<String> {
            let pty_system = native_pty_system();
            let pair = pty_system.openpty(PtySize {
                rows: 30,
                cols: 120,
                pixel_width: 0,
                pixel_height: 0,
            })?;
            let mut cmd = CommandBuilder::new(&args.command);
            cmd.args(&args.args);
            cmd.cwd(&ws);
            let mut child = pair.slave.spawn_command(cmd)?;
            drop(pair.slave);
            let mut reader = pair.master.try_clone_reader()?;
            let mut buf = String::new();
            let _ = reader.read_to_string(&mut buf);
            let status = child.wait()?;
            Ok(format!("exit_code: {}\n{}", status.exit_code(), buf))
        })
        .await??;

        let redacted = security::redact_secrets(&output);
        Ok(truncate_output(&redacted, 16_000))
    }
}
