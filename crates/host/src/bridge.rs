use std::path::PathBuf;
use std::sync::{Arc, OnceLock};

use agent::AgentEngine;
use config::AgentConfig;
use dashmap::DashMap;
use ninide_error_codes::RpcError;
use protocol::{AgentEvent, ApprovalResponse};
use serde::Deserialize;
use serde_json::json;
use tokio::sync::mpsc;
use tokio_util::sync::CancellationToken;

use crate::rpc::dispatch::register;
use crate::rpc::transport::submit_notification;
use crate::state::AppState;

static ACTIVE_CANCELS: OnceLock<DashMap<String, CancellationToken>> = OnceLock::new();
static ACTIVE_ENGINES: OnceLock<DashMap<String, Arc<AgentEngine>>> = OnceLock::new();

fn active_cancels() -> &'static DashMap<String, CancellationToken> {
    ACTIVE_CANCELS.get_or_init(DashMap::new)
}

fn active_engines() -> &'static DashMap<String, Arc<AgentEngine>> {
    ACTIVE_ENGINES.get_or_init(DashMap::new)
}

#[derive(Debug, Deserialize)]
struct PromptParams {
    #[serde(rename = "sessionId")]
    session_id: String,
    #[serde(rename = "workspaceRoot")]
    workspace_root: String,
    prompt: String,
    #[serde(rename = "apiKey", default)]
    api_key: Option<String>,
}

#[derive(Debug, Deserialize)]
struct AbortParams {
    #[serde(rename = "sessionId")]
    session_id: String,
}

#[derive(Debug, Deserialize)]
struct ApproveParams {
    #[serde(rename = "sessionId")]
    session_id: String,
    response: ApprovalResponse,
}

#[derive(Debug, Deserialize)]
struct RewindParams {
    #[serde(rename = "sessionId")]
    session_id: String,
    #[serde(rename = "snapshotId")]
    snapshot_id: String,
}

#[derive(Debug, Deserialize)]
struct InlineParams {
    #[serde(rename = "sessionId")]
    session_id: String,
    #[serde(rename = "workspaceRoot")]
    workspace_root: String,
    #[serde(rename = "filePath")]
    file_path: String,
    prefix: String,
    suffix: String,
    #[serde(rename = "apiKey", default)]
    api_key: Option<String>,
}

fn get_or_create_engine(
    state: &Arc<AppState>,
    session_id: &str,
    workspace_root: PathBuf,
    api_key: Option<String>,
) -> Result<Arc<AgentEngine>, RpcError> {
    if let Some(eng) = active_engines().get(session_id) {
        return Ok(eng.value().clone());
    }
    let data_dir = state.data_dir_path().to_path_buf();
    let cfg = AgentConfig::load_from_workspace(&workspace_root, &data_dir)
        .map_err(|e| RpcError::Internal(e.to_string()))?;
    let key_lookup = Arc::new(move |_profile_id: &str| {
        api_key
            .clone()
            .or_else(|| std::env::var("OPENAI_API_KEY").ok())
            .or_else(|| std::env::var("ANTHROPIC_API_KEY").ok())
            .or_else(|| std::env::var("GEMINI_API_KEY").ok())
    });
    let engine = Arc::new(
        AgentEngine::new(workspace_root, data_dir, cfg, key_lookup)
            .map_err(|e| RpcError::Internal(e.to_string()))?,
    );
    active_engines().insert(session_id.to_string(), engine.clone());
    Ok(engine)
}

pub fn install_agent_handlers() {
    register(
        "agent.prompt",
        Arc::new(|state, params| {
            Box::pin(async move {
                let parsed: PromptParams = serde_json::from_value(params)
                    .map_err(|e| RpcError::InvalidParams(e.to_string()))?;
                let engine = get_or_create_engine(
                    &state,
                    &parsed.session_id,
                    PathBuf::from(&parsed.workspace_root),
                    parsed.api_key,
                )?;

                let cancel = CancellationToken::new();
                active_cancels().insert(parsed.session_id.clone(), cancel.clone());

                let (tx, mut rx) = mpsc::channel::<AgentEvent>(128);
                let sid_clone = parsed.session_id.clone();
                let fwd = tokio::spawn(async move {
                    while let Some(ev) = rx.recv().await {
                        if let Ok(val) = serde_json::to_value(&ev) {
                            let _ = submit_notification("agent.event".to_string(), val);
                        }
                    }
                    active_cancels().remove(&sid_clone);
                });

                let reply = engine
                    .run_turn(parsed.session_id.clone(), parsed.prompt, tx, cancel)
                    .await
                    .map_err(|e| RpcError::Internal(format!("{e:#}")))?;
                let _ = fwd.await;

                Ok(json!({ "ok": true, "reply": reply }))
            })
        }),
    );

    register(
        "agent.abort",
        Arc::new(|_state, params| {
            Box::pin(async move {
                let parsed: AbortParams = serde_json::from_value(params)
                    .map_err(|e| RpcError::InvalidParams(e.to_string()))?;
                if let Some((_, token)) = active_cancels().remove(&parsed.session_id) {
                    token.cancel();
                    return Ok(json!({ "aborted": true }));
                }
                Ok(json!({ "aborted": false }))
            })
        }),
    );

    register(
        "agent.approve",
        Arc::new(|_state, params| {
            Box::pin(async move {
                let parsed: ApproveParams = serde_json::from_value(params)
                    .map_err(|e| RpcError::InvalidParams(e.to_string()))?;
                let resolved = active_engines()
                    .get(&parsed.session_id)
                    .map(|eng| eng.approval_gate.resolve(parsed.response))
                    .unwrap_or(false);
                Ok(json!({ "resolved": resolved }))
            })
        }),
    );

    register(
        "agent.rewind",
        Arc::new(|_state, params| {
            Box::pin(async move {
                let parsed: RewindParams = serde_json::from_value(params)
                    .map_err(|e| RpcError::InvalidParams(e.to_string()))?;
                let eng = active_engines()
                    .get(&parsed.session_id)
                    .ok_or_else(|| RpcError::InvalidParams("unknown session".to_string()))?;
                let path = eng
                    .rewind
                    .restore_snapshot(&parsed.snapshot_id)
                    .map_err(|e| RpcError::Internal(e.to_string()))?;
                Ok(json!({ "restored": path.to_string_lossy() }))
            })
        }),
    );

    register(
        "agent.inline",
        Arc::new(|state, params| {
            Box::pin(async move {
                let parsed: InlineParams = serde_json::from_value(params)
                    .map_err(|e| RpcError::InvalidParams(e.to_string()))?;
                let engine = get_or_create_engine(
                    &state,
                    &parsed.session_id,
                    PathBuf::from(&parsed.workspace_root),
                    parsed.api_key,
                )?;
                let cancel = CancellationToken::new();
                let completion = engine
                    .run_inline_completion(parsed.file_path, parsed.prefix, parsed.suffix, cancel)
                    .await
                    .map_err(|e| RpcError::Internal(format!("{e:#}")))?;
                Ok(json!({ "completion": completion }))
            })
        }),
    );
}
