mod client;
mod tui;

use clap::{Parser, Subcommand};
use client::{HarnessConfig, build_http_client, resolve_harness_config, rpc_call};
use serde_json::{Value, json};
use std::env;
use std::path::{Path, PathBuf};
use std::process::{self, Command};
use std::time::{Duration, Instant};

#[derive(Parser, Debug)]
#[command(name = "ninsor", about = "Official hybrid CLI & TUI for desktop IDE & agent harness")]
struct Cli {
    #[arg(long, global = true)]
    url: Option<String>,

    #[arg(long, global = true)]
    token: Option<String>,

    #[arg(long, global = true)]
    pretty: bool,

    #[command(subcommand)]
    command: Option<Commands>,

    #[arg(value_name = "PATH")]
    path: Option<PathBuf>,
}

#[derive(Subcommand, Debug)]
enum Commands {
    Status,
    Providers,
    Models,
    Workspaces,
    Sessions {
        #[arg(long)]
        cwd: Option<String>,
    },
    #[command(name = "new-session")]
    NewSession {
        #[arg(long)]
        cwd: Option<String>,
        #[arg(long)]
        model: Option<String>,
    },
    Exec {
        #[arg(long)]
        cwd: Option<String>,
        #[arg(long)]
        session: Option<String>,
        #[arg(long)]
        model: Option<String>,
        #[arg(short = 'p', long)]
        print: bool,
        #[arg(required = true)]
        prompt: Vec<String>,
    },
    Resume {
        session_id: String,
    },
    Tail {
        session_id: Option<String>,
        #[arg(long)]
        since: Option<u64>,
    },
    #[command(name = "event-log")]
    EventLog {
        session_id: String,
        #[arg(long)]
        limit: Option<u64>,
        #[arg(long)]
        since: Option<u64>,
    },
    Abort {
        session_id: String,
    },
    Wait {
        session_id: String,
        #[arg(long = "timeout-ms", default_value_t = 60_000)]
        timeout_ms: u64,
    },
    Tui {
        #[arg(long)]
        cwd: Option<String>,
        #[arg(long)]
        session: Option<String>,
        #[arg(long)]
        model: Option<String>,
    },
    Open {
        path: Option<PathBuf>,
    },
}

fn emit_json(value: &Value, pretty: bool) {
    let text = if pretty {
        serde_json::to_string_pretty(value)
    } else {
        serde_json::to_string(value)
    }
    .unwrap_or_else(|_| "{}".to_string());
    println!("{text}");
}

fn find_desktop_executable() -> Option<PathBuf> {
    if let Ok(explicit) = env::var("APP_DESKTOP_EXE") {
        let p = PathBuf::from(explicit);
        if p.exists() {
            return Some(p);
        }
    }
    if let Ok(exe) = env::current_exe() {
        if let Some(bin_dir) = exe.parent() {
            let parent = bin_dir.parent().unwrap_or(bin_dir);
            for candidate_dir in [bin_dir, parent] {
                for name in ["Ninsor.exe", "NinIDE.exe", "app.exe"] {
                    let candidate = candidate_dir.join(name);
                    if candidate.exists() && candidate != exe {
                        return Some(candidate);
                    }
                }
            }
        }
    }
    None
}

fn launch_desktop(target: Option<&Path>) -> Result<(), String> {
    let desktop_exe = find_desktop_executable()
        .ok_or_else(|| "Desktop executable not found adjacent to CLI binary (set APP_DESKTOP_EXE)".to_string())?;
    let mut cmd = Command::new(&desktop_exe);
    if let Some(path) = target {
        cmd.arg(path);
    }
    cmd.spawn()
        .map_err(|e| format!("failed to launch {}: {e}", desktop_exe.display()))?;
    Ok(())
}

async fn run_tail(cfg: &HarnessConfig, session_id: Option<&str>, since: Option<u64>) -> Result<(), String> {
    let client = build_http_client(3600)?;
    let mut url = format!("{}/api/events.mux", cfg.base_url);
    if let Some(s) = since {
        url.push_str(&format!("?since={s}"));
    }
    let mut req = client.get(&url);
    if !cfg.token.is_empty() {
        req = req.bearer_auth(&cfg.token);
    }
    let mut resp = req
        .send()
        .await
        .map_err(|e| format!("SSE connect failed ({url}): {e}"))?;
    if !resp.status().is_success() {
        return Err(format!("SSE HTTP {}", resp.status().as_u16()));
    }

    let mut buffer = String::new();
    while let Some(bytes) = resp
        .chunk()
        .await
        .map_err(|e| format!("SSE stream error: {e}"))?
    {
        buffer.push_str(&String::from_utf8_lossy(&bytes));
        while let Some(idx) = buffer.find("\n\n") {
            let frame = buffer[..idx].to_string();
            buffer = buffer[idx + 2..].to_string();
            let data: String = frame
                .lines()
                .filter_map(|line| line.strip_prefix("data:"))
                .map(str::trim)
                .collect::<Vec<_>>()
                .join("\n");
            if data.is_empty() {
                continue;
            }
            if data == "[DONE]" {
                return Ok(());
            }
            if let Ok(json_val) = serde_json::from_str::<Value>(&data) {
                let matches_session = match session_id {
                    None => true,
                    Some(sid) => {
                        json_val.get("sessionId").and_then(Value::as_str) == Some(sid)
                            || json_val
                                .get("payload")
                                .and_then(|p| p.get("sessionId"))
                                .and_then(Value::as_str)
                                == Some(sid)
                    }
                };
                if matches_session {
                    println!("{}", serde_json::to_string(&json_val).unwrap_or(data));
                }
            } else {
                println!("{data}");
            }
        }
    }
    Ok(())
}

async fn run_command(cli: Cli) -> Result<i32, String> {
    let cfg = resolve_harness_config(cli.url.as_deref(), cli.token.as_deref())?;
    let client = build_http_client(30)?;
    let pretty = cli.pretty;

    match cli.command {
        None => {
            if let Some(target) = cli.path {
                launch_desktop(Some(&target))?;
                return Ok(0);
            }
            launch_desktop(None)?;
            Ok(0)
        }
        Some(Commands::Open { path }) => {
            launch_desktop(path.as_deref())?;
            Ok(0)
        }
        Some(Commands::Tui { cwd, session, model }) => {
            tui::run_tui(cfg, cwd, session, model).await?;
            Ok(0)
        }
        Some(Commands::Status) => {
            let res = rpc_call(&client, &cfg, "host.describe", None).await?;
            emit_json(&res, pretty);
            Ok(0)
        }
        Some(Commands::Providers) => {
            let res = rpc_call(&client, &cfg, "llm.providers", None).await?;
            emit_json(&res, pretty);
            Ok(0)
        }
        Some(Commands::Models) => {
            let res = rpc_call(&client, &cfg, "llm.models", None).await?;
            emit_json(&res, pretty);
            Ok(0)
        }
        Some(Commands::Workspaces) => {
            let res = rpc_call(&client, &cfg, "workspace.list", None).await?;
            emit_json(&res, pretty);
            Ok(0)
        }
        Some(Commands::Sessions { cwd }) => {
            let body = cwd.map(|c| json!({ "cwd": c })).unwrap_or_else(|| json!({}));
            let res = rpc_call(&client, &cfg, "agent.session-list", Some(body)).await?;
            emit_json(&res, pretty);
            Ok(0)
        }
        Some(Commands::NewSession { cwd, model }) => {
            let mut body = serde_json::Map::new();
            if let Some(c) = cwd {
                body.insert("cwd".into(), json!(c));
            }
            if let Some(m) = model {
                body.insert("model".into(), json!(m));
            }
            let res = rpc_call(&client, &cfg, "agent.new-session", Some(Value::Object(body))).await?;
            emit_json(&res, pretty);
            Ok(0)
        }
        Some(Commands::Exec { cwd, session, model, print, prompt }) => {
            let sid = if let Some(s) = session {
                s
            } else {
                let mut init = serde_json::Map::new();
                if let Some(c) = cwd {
                    init.insert("cwd".into(), json!(c));
                }
                if let Some(m) = model {
                    init.insert("model".into(), json!(m));
                }
                let created = rpc_call(&client, &cfg, "agent.new-session", Some(Value::Object(init))).await?;
                created
                    .get("sessionId")
                    .and_then(Value::as_str)
                    .map(str::to_string)
                    .ok_or_else(|| "agent.new-session did not return a sessionId".to_string())?
            };
            let result = rpc_call(
                &client,
                &cfg,
                "agent.prompt",
                Some(json!({ "sessionId": sid, "prompt": prompt.join(" ") })),
            )
            .await?;
            if print {
                if let Some(text) = result.get("text").and_then(Value::as_str) {
                    println!("{text}");
                } else {
                    emit_json(&result, pretty);
                }
            } else {
                emit_json(&json!({ "sessionId": sid, "result": result }), pretty);
            }
            Ok(0)
        }
        Some(Commands::Resume { session_id }) => {
            let res = rpc_call(
                &client,
                &cfg,
                "agent.session-load",
                Some(json!({ "sessionId": session_id })),
            )
            .await?;
            emit_json(&res, pretty);
            Ok(0)
        }
        Some(Commands::Tail { session_id, since }) => {
            run_tail(&cfg, session_id.as_deref(), since).await?;
            Ok(0)
        }
        Some(Commands::EventLog { session_id, limit, since }) => {
            let mut body = serde_json::Map::new();
            body.insert("sessionId".into(), json!(session_id));
            if let Some(l) = limit {
                body.insert("limit".into(), json!(l));
            }
            if let Some(s) = since {
                body.insert("sinceSequence".into(), json!(s));
            }
            let res = rpc_call(&client, &cfg, "agent.event-log", Some(Value::Object(body))).await?;
            emit_json(&res, pretty);
            Ok(0)
        }
        Some(Commands::Abort { session_id }) => {
            let res = rpc_call(&client, &cfg, "agent.abort", Some(json!({ "sessionId": session_id }))).await?;
            emit_json(&res, pretty);
            Ok(0)
        }
        Some(Commands::Wait { session_id, timeout_ms }) => {
            let deadline = Instant::now() + Duration::from_millis(timeout_ms);
            while Instant::now() < deadline {
                let events = rpc_call(
                    &client,
                    &cfg,
                    "agent.event-log",
                    Some(json!({ "sessionId": session_id, "limit": 50 })),
                )
                .await?;
                if let Some(arr) = events.as_array() {
                    if let Some(tail) = arr.last() {
                        let status = tail
                            .get("payload")
                            .and_then(|p| p.get("status").or_else(|| p.get("state")))
                            .or_else(|| tail.get("type"))
                            .and_then(Value::as_str)
                            .unwrap_or("");
                        if matches!(status, "idle" | "done" | "aborted" | "error") {
                            emit_json(&json!({ "sessionId": session_id, "status": status }), pretty);
                            return Ok(0);
                        }
                    }
                }
                tokio::time::sleep(Duration::from_millis(400)).await;
            }
            Err(format!("timeout waiting for session {session_id}"))
        }
    }
}

#[tokio::main]
async fn main() {
    let cli = Cli::parse();
    match run_command(cli).await {
        Ok(code) => process::exit(code),
        Err(err) => {
            eprintln!("error: {err}");
            process::exit(1);
        }
    }
}
