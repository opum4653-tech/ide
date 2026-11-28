use anyhow::Result;
use async_trait::async_trait;
use schemars::{schema_for, JsonSchema};
use serde::Deserialize;
use serde_json::Value;
use tokio::process::Command;

use crate::base::{Tool, ToolContext};
use crate::truncator::truncate_output;

#[derive(Debug, Deserialize, JsonSchema)]
pub struct DiagnosticsInput {
    #[serde(default)]
    pub target: Option<String>,
}

pub struct DiagnosticsTool;

#[async_trait]
impl Tool for DiagnosticsTool {
    fn name(&self) -> &str {
        "diagnostics"
    }

    fn description(&self) -> &str {
        "Run fast compiler/typecheck diagnostics (auto-detects Cargo/TypeScript) and return errors."
    }

    fn input_schema(&self) -> Value {
        serde_json::to_value(schema_for!(DiagnosticsInput)).unwrap_or_default()
    }

    fn read_only(&self) -> bool {
        true
    }

    async fn execute(&self, ctx: &ToolContext, input: Value) -> Result<String> {
        let args: DiagnosticsInput =
            serde_json::from_value(input).unwrap_or(DiagnosticsInput { target: None });
        let target = args.target.as_deref().unwrap_or("auto");

        let has_cargo = ctx.workspace_root.join("Cargo.toml").is_file()
            || ctx.workspace_root.join("crates").join("Cargo.toml").is_file();
        let has_ts = ctx.workspace_root.join("tsconfig.json").is_file();

        let (prog, cmd_args): (&str, Vec<&str>) = if target == "rust" || (target == "auto" && has_cargo) {
            if ctx.workspace_root.join("crates").join("Cargo.toml").is_file() {
                ("cargo", vec!["check", "--manifest-path", "crates/Cargo.toml", "--message-format=short"])
            } else {
                ("cargo", vec!["check", "--message-format=short"])
            }
        } else if target == "ts" || (target == "auto" && has_ts) {
            if cfg!(windows) {
                ("cmd", vec!["/C", "npx tsc --noEmit"])
            } else {
                ("npx", vec!["tsc", "--noEmit"])
            }
        } else {
            return Ok("No supported Cargo.toml or tsconfig.json found for diagnostics.".to_string());
        };

        let out = Command::new(prog)
            .args(&cmd_args)
            .current_dir(&ctx.workspace_root)
            .output()
            .await?;

        let combined = format!(
            "exit_code: {}\n{}\n{}",
            out.status.code().unwrap_or(-1),
            String::from_utf8_lossy(&out.stdout),
            String::from_utf8_lossy(&out.stderr)
        );
        Ok(truncate_output(&combined, 12_000))
    }
}
