use std::path::PathBuf;
use std::sync::Arc;
use std::time::Instant;

use anyhow::{Context, Result};
use config::AgentConfig;
use llm::{LlmRequest, LlmStreamEvent, ModelRouter};
use memory::{compact_messages_if_needed, EpisodicStore, RewindManager, SemanticMemory};
use protocol::{AgentEvent, ApprovalDecision, ContentBlock, Message, Role, TokenUsage};
use security::{ApprovalGate, PolicyDecision, SecurityPolicy};
use subagents::SwarmSupervisor;
use telemetry::MetricsCollector;
use tokio::sync::mpsc;
use tokio_util::sync::CancellationToken;
use tools::{build_default_registry, ToolContext};
use uuid::Uuid;

use crate::delegate::DelegateSubagentsTool;
use crate::guard::LoopGuard;
use crate::plan::{ManagePlanTool, PlanBoard};
use crate::prompt::compile_system_prompt;

pub struct AgentEngine {
    pub workspace_root: PathBuf,
    pub config: AgentConfig,
    pub router: ModelRouter,
    pub episodic: Arc<EpisodicStore>,
    pub semantic: Arc<SemanticMemory>,
    pub rewind: Arc<RewindManager>,
    pub policy: Arc<SecurityPolicy>,
    pub approval_gate: Arc<ApprovalGate>,
    pub metrics: Arc<MetricsCollector>,
}

impl AgentEngine {
    pub fn new(
        workspace_root: PathBuf,
        data_dir: PathBuf,
        config: AgentConfig,
        api_key_lookup: Arc<dyn Fn(&str) -> Option<String> + Send + Sync>,
    ) -> Result<Self> {
        let db_path = data_dir.join("agent.sqlite");
        let snapshots_dir = data_dir.join("snapshots");
        Ok(Self {
            workspace_root,
            router: ModelRouter::new(config.clone(), api_key_lookup),
            config,
            episodic: Arc::new(EpisodicStore::open(&db_path)?),
            semantic: Arc::new(SemanticMemory::open(&db_path)?),
            rewind: Arc::new(RewindManager::new(snapshots_dir)?),
            policy: Arc::new(SecurityPolicy::default()),
            approval_gate: Arc::new(ApprovalGate::default()),
            metrics: Arc::new(MetricsCollector::default()),
        })
    }

    pub async fn run_inline_completion(
        &self,
        file_path: String,
        prefix: String,
        suffix: String,
        cancel: CancellationToken,
    ) -> Result<String> {
        let profile = self
            .router
            .select_profile(llm::router::RouteTier::Fast)
            .context("no model profile configured")?
            .clone();
        let provider = self
            .router
            .build_provider(&profile)
            .context("failed to initialize LLM provider")?;
        let req = llm::fim::build_fim_request(
            profile.model,
            &file_path,
            &prefix,
            &suffix,
            512,
        );
        let (tx, mut rx) = mpsc::channel(32);
        let drain = tokio::spawn(async move { while rx.recv().await.is_some() {} });
        let resp = provider.stream_chat(req, tx, cancel).await?;
        let _ = drain.await;
        Ok(resp.text)
    }

    pub async fn run_turn(
        &self,
        session_id: String,
        user_prompt: String,
        event_tx: mpsc::Sender<AgentEvent>,
        cancel: CancellationToken,
    ) -> Result<String> {
        let turn_id = Uuid::new_v4().to_string();
        let _ = event_tx
            .send(AgentEvent::TurnStarted {
                session_id: session_id.clone(),
                turn_id: turn_id.clone(),
            })
            .await;

        let profile = self
            .router
            .select_profile(llm::router::RouteTier::Reasoning)
            .context("no active model profile configured")?
            .clone();
        let provider = self
            .router
            .build_provider(&profile)
            .context("failed to initialize LLM provider")?;

        let system_prompt = compile_system_prompt(&self.workspace_root, &self.semantic);
        let mut messages = self.episodic.load_session(&session_id)?;
        let user_msg = Message::text(Role::User, user_prompt);
        let mut seq = messages.len() as i64;
        self.episodic.append_message(&session_id, seq, &user_msg)?;
        seq += 1;
        messages.push(user_msg);

        let supervisor = Arc::new(SwarmSupervisor::new(self.config.max_parallel_subagents));
        let mut base_registry = build_default_registry();
        let worker_registry = Arc::new(build_default_registry());
        base_registry.register(Arc::new(ManagePlanTool {
            board: Arc::new(PlanBoard::default()),
        }));
        base_registry.register(Arc::new(DelegateSubagentsTool {
            session_id: session_id.clone(),
            turn_id: turn_id.clone(),
            model: profile.model.clone(),
            provider: provider.clone(),
            registry: worker_registry,
            supervisor,
            event_tx: event_tx.clone(),
        }));
        let registry = Arc::new(base_registry);

        let tool_ctx = ToolContext {
            workspace_root: self.workspace_root.clone(),
            rewind: self.rewind.clone(),
            locker: Arc::new(security::PathLocker::default()),
            episodic: Some(self.episodic.clone()),
            semantic: Some(self.semantic.clone()),
            cancel: cancel.clone(),
        };

        let mut loop_guard = LoopGuard::default();
        let mut total_usage = TokenUsage::default();
        let mut final_text = String::new();
        let mut stop_reason = "end_turn".to_string();

        for _step in 0..self.config.max_turns_per_request {
            if cancel.is_cancelled() {
                stop_reason = "cancelled".to_string();
                break;
            }

            if let Some((before, after)) = compact_messages_if_needed(
                &system_prompt,
                &mut messages,
                profile.max_context_tokens,
                self.config.compaction_threshold_ratio,
            ) {
                let _ = event_tx
                    .send(AgentEvent::CompactionTriggered {
                        session_id: session_id.clone(),
                        before_tokens: before,
                        after_tokens: after,
                    })
                    .await;
            }

            let (llm_tx, mut llm_rx) = mpsc::channel(128);
            let fwd_tx = event_tx.clone();
            let fwd_sid = session_id.clone();
            let fwd_tid = turn_id.clone();
            let fwd_task = tokio::spawn(async move {
                while let Some(ev) = llm_rx.recv().await {
                    match ev {
                        LlmStreamEvent::TextDelta(delta) => {
                            let _ = fwd_tx
                                .send(AgentEvent::TextDelta {
                                    session_id: fwd_sid.clone(),
                                    turn_id: fwd_tid.clone(),
                                    delta,
                                })
                                .await;
                        }
                        LlmStreamEvent::ThinkingDelta(delta) => {
                            let _ = fwd_tx
                                .send(AgentEvent::ThinkingDelta {
                                    session_id: fwd_sid.clone(),
                                    turn_id: fwd_tid.clone(),
                                    delta,
                                })
                                .await;
                        }
                        _ => {}
                    }
                }
            });

            let req = LlmRequest {
                model: profile.model.clone(),
                system_prompt: system_prompt.clone(),
                messages: messages.clone(),
                tools: registry.definitions(None),
                max_output_tokens: profile.max_output_tokens,
                enable_prompt_cache: profile.supports_prompt_cache,
            };

            let resp = provider.stream_chat(req, llm_tx, cancel.clone()).await?;
            let _ = fwd_task.await;

            total_usage.input_tokens += resp.usage.input_tokens;
            total_usage.output_tokens += resp.usage.output_tokens;
            total_usage.cache_read_tokens += resp.usage.cache_read_tokens;
            total_usage.cache_write_tokens += resp.usage.cache_write_tokens;
            self.metrics
                .record_tokens(resp.usage.input_tokens, resp.usage.output_tokens);
            stop_reason = resp.stop_reason.clone();

            let mut assistant_blocks = Vec::new();
            if !resp.text.is_empty() {
                final_text = resp.text.clone();
                assistant_blocks.push(ContentBlock::Text {
                    text: resp.text.clone(),
                });
            }
            for tc in &resp.tool_calls {
                assistant_blocks.push(ContentBlock::ToolUse {
                    id: tc.id.clone(),
                    name: tc.name.clone(),
                    input: tc.input.clone(),
                });
            }
            let assistant_msg = Message {
                id: Uuid::new_v4(),
                role: Role::Assistant,
                content: assistant_blocks,
                created_at: chrono::Utc::now(),
            };
            self.episodic.append_message(&session_id, seq, &assistant_msg)?;
            seq += 1;
            messages.push(assistant_msg);

            if resp.tool_calls.is_empty() {
                break;
            }

            let mut tool_results = Vec::new();
            for tc in resp.tool_calls {
                let start = Instant::now();
                let _ = event_tx
                    .send(AgentEvent::ToolCallStart {
                        session_id: session_id.clone(),
                        turn_id: turn_id.clone(),
                        tool_call_id: tc.id.clone(),
                        tool_name: tc.name.clone(),
                        input: tc.input.clone(),
                        subagent_id: None,
                    })
                    .await;

                let (output, is_error) = match registry.get(&tc.name) {
                    None => (format!("Unknown tool: {}", tc.name), true),
                    Some(tool) => {
                        let allowed = match self.policy.check_tool(&tc.name, tool.approval_kind()) {
                            PolicyDecision::Allow => true,
                            PolicyDecision::Deny => false,
                            PolicyDecision::Ask => {
                                if let Some(kind) = tool.approval_kind() {
                                    let (req, rx) = self.approval_gate.create_request(
                                        kind,
                                        format!("Allow {}?", tc.name),
                                        tc.input.to_string(),
                                        tc.input.clone(),
                                    );
                                    let _ = event_tx
                                        .send(AgentEvent::ApprovalRequested {
                                            session_id: session_id.clone(),
                                            request: req,
                                        })
                                        .await;
                                    match rx.await {
                                        Ok(ApprovalDecision::AllowOnce) => true,
                                        Ok(ApprovalDecision::AllowSession) => {
                                            self.policy.allow_session(&tc.name);
                                            true
                                        }
                                        Ok(ApprovalDecision::AllowAlways) => {
                                            self.policy.allow_always(&tc.name);
                                            true
                                        }
                                        _ => false,
                                    }
                                } else {
                                    true
                                }
                            }
                        };

                        if !allowed {
                            ("Denied by user or security policy.".to_string(), true)
                        } else {
                            match tool.execute(&tool_ctx, tc.input.clone()).await {
                                Ok(out) => (out, false),
                                Err(err) => (format!("Error: {err:#}"), true),
                            }
                        }
                    }
                };

                self.metrics.record_tool_call(is_error);
                let doom = loop_guard.record(&tc.name, &tc.input.to_string(), is_error);
                let final_out = if doom {
                    format!("{output}\n\n[LoopGuard] This exact tool call failed 3 times consecutively. Choose a different approach.")
                } else {
                    output
                };

                let _ = event_tx
                    .send(AgentEvent::ToolCallEnd {
                        session_id: session_id.clone(),
                        turn_id: turn_id.clone(),
                        tool_call_id: tc.id.clone(),
                        tool_name: tc.name.clone(),
                        output: final_out.clone(),
                        is_error,
                        duration_ms: start.elapsed().as_millis() as u64,
                    })
                    .await;

                tool_results.push(ContentBlock::ToolResult {
                    tool_use_id: tc.id,
                    content: final_out,
                    is_error,
                });
            }

            let tool_msg = Message {
                id: Uuid::new_v4(),
                role: Role::Tool,
                content: tool_results,
                created_at: chrono::Utc::now(),
            };
            self.episodic.append_message(&session_id, seq, &tool_msg)?;
            seq += 1;
            messages.push(tool_msg);
        }

        let _ = event_tx
            .send(AgentEvent::TurnCompleted {
                session_id,
                turn_id,
                usage: total_usage,
                stop_reason,
            })
            .await;

        Ok(final_text)
    }
}
