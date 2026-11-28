use std::path::Path;

use anyhow::Result;
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ProviderKind {
    Anthropic,
    OpenAi,
    Gemini,
    DeepSeek,
    OpenAiCompatible,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ModelProfile {
    pub id: String,
    pub provider: ProviderKind,
    pub model: String,
    pub base_url: Option<String>,
    pub max_context_tokens: u64,
    pub max_output_tokens: u64,
    pub supports_tools: bool,
    pub supports_prompt_cache: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AgentConfig {
    pub default_profile: String,
    pub fast_profile: Option<String>,
    pub max_turns_per_request: usize,
    pub max_parallel_subagents: usize,
    pub compaction_threshold_ratio: f32,
    pub command_timeout_secs: u64,
    pub profiles: Vec<ModelProfile>,
}

impl Default for AgentConfig {
    fn default() -> Self {
        Self {
            default_profile: "default".to_string(),
            fast_profile: None,
            max_turns_per_request: 32,
            max_parallel_subagents: 4,
            compaction_threshold_ratio: 0.78,
            command_timeout_secs: 120,
            profiles: vec![ModelProfile {
                id: "default".to_string(),
                provider: ProviderKind::OpenAi,
                model: "gpt-4.1".to_string(),
                base_url: None,
                max_context_tokens: 128_000,
                max_output_tokens: 16_384,
                supports_tools: true,
                supports_prompt_cache: true,
            }],
        }
    }
}

impl AgentConfig {
    pub fn load_from_workspace(workspace_root: &Path, data_dir: &Path) -> Result<Self> {
        let mut cfg = Self::default();
        let global_path = data_dir.join("agent-config.json");
        if global_path.is_file() {
            if let Ok(raw) = std::fs::read_to_string(&global_path) {
                if let Ok(parsed) = serde_json::from_str::<AgentConfig>(&raw) {
                    cfg = parsed;
                }
            }
        }
        let local_path = workspace_root.join(".ninide").join("agent-config.json");
        if local_path.is_file() {
            if let Ok(raw) = std::fs::read_to_string(&local_path) {
                if let Ok(parsed) = serde_json::from_str::<AgentConfig>(&raw) {
                    cfg = parsed;
                }
            }
        }
        Ok(cfg)
    }

    pub fn active_profile(&self) -> Option<&ModelProfile> {
        self.profiles
            .iter()
            .find(|p| p.id == self.default_profile)
            .or_else(|| self.profiles.first())
    }
}
