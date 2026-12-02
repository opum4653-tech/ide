use std::time::Duration;

use anyhow::{bail, Result};
use async_trait::async_trait;
use protocol::ApprovalKind;
use schemars::{schema_for, JsonSchema};
use serde::Deserialize;
use serde_json::Value;
use tokio::process::Command;

use crate::base::{Tool, ToolContext};
use crate::truncator::truncate_output;

#[derive(Debug, Deserialize, JsonSchema)]
pub struct RunCommandInput {
    pub command: String,
    #[serde(default)]
    pub timeout_secs: Option<u64>,
}

pub struct RunCommandTool;

#[async_trait]
impl Tool for RunCommandTool {
    fn name(&self) -> &str {
        "run_command"
    }
    fn description(&self) -> &str {
        "Execute a shell command inside the workspace with timeout and secret redaction."
    }
    fn input_schema(&self) -> Value {
        serde_json::to_value(schema_for!(RunCommandInput)).unwrap_or_default()
    }
    fn approval_kind(&self) -> Option<ApprovalKind> {
        Some(ApprovalKind::ShellExec)
    }

    async fn execute(&self, ctx: &ToolContext, input: Value) -> Result<String> {
        let args: RunCommandInput = serde_json::from_value(input)?;
        match security::assess_command(&args.command) {
            security::CommandRisk::Blocked => bail!("command blocked by security policy"),
            security::CommandRisk::Safe | security::CommandRisk::RequiresApproval => {}
        }

        let timeout = Duration::from_secs(args.timeout_secs.unwrap_or(120));
        let mut cmd = if cfg!(windows) {
            let mut c = Command::new("powershell");
            c.args(["-NoProfile", "-Command", &args.command]);
            c
        } else {
            let mut c = Command::new("sh");
            c.args(["-lc", &args.command]);
            c
        };
        cmd.current_dir(&ctx.workspace_root);
        cmd.stdout(std::process::Stdio::piped());
        cmd.stderr(std::process::Stdio::piped());
        cmd.kill_on_drop(true);

        let child = cmd.spawn()?;
        let job_guard = security::ProcessJobGuard::new().ok();
        if let (Some(ref job), Some(pid)) = (&job_guard, child.id()) {
            let _ = job.assign_pid(pid);
        }

        let output = tokio::select! {
            _ = ctx.cancel.cancelled() => {
                if let Some(ref job) = job_guard {
                    job.terminate(1);
                }
                bail!("command cancelled")
            }
            res = tokio::time::timeout(timeout, child.wait_with_output()) => {
                match res {
                    Ok(inner) => inner?,
                    Err(_) => {
                        if let Some(ref job) = job_guard {
                            job.terminate(1);
                        }
                        bail!("command timed out after {}s", timeout.as_secs())
                    }
                }
            }
        };

        let stdout = String::from_utf8_lossy(&output.stdout);
        let stderr = String::from_utf8_lossy(&output.stderr);
        let combined = format!(
            "exit_code: {}\n--- stdout ---\n{}\n--- stderr ---\n{}",
            output.status.code().unwrap_or(-1),
            stdout,
            stderr
        );
        let redacted = security::redact_secrets(&combined);
        Ok(truncate_output(&redacted, 16_000))
    }
}
