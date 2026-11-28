use std::sync::Arc;

use config::{AgentConfig, ModelProfile, ProviderKind};

use crate::adapters::{
    anthropic::AnthropicProvider, gemini::GeminiProvider, openai::OpenAiProvider,
};
use crate::provider::LlmProvider;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum RouteTier {
    Reasoning,
    Fast,
}

pub struct ModelRouter {
    config: AgentConfig,
    api_key_lookup: Arc<dyn Fn(&str) -> Option<String> + Send + Sync>,
}

impl ModelRouter {
    pub fn new(
        config: AgentConfig,
        api_key_lookup: Arc<dyn Fn(&str) -> Option<String> + Send + Sync>,
    ) -> Self {
        Self {
            config,
            api_key_lookup,
        }
    }

    pub fn select_profile(&self, tier: RouteTier) -> Option<&ModelProfile> {
        if tier == RouteTier::Fast {
            if let Some(ref fast_id) = self.config.fast_profile {
                if let Some(found) = self.config.profiles.iter().find(|p| &p.id == fast_id) {
                    return Some(found);
                }
            }
        }
        self.config.active_profile()
    }

    pub fn build_provider(&self, profile: &ModelProfile) -> Option<Arc<dyn LlmProvider>> {
        let key = (self.api_key_lookup)(&profile.id).unwrap_or_default();
        match profile.provider {
            ProviderKind::Anthropic => Some(Arc::new(AnthropicProvider::new(
                key,
                profile.base_url.clone(),
            ))),
            ProviderKind::OpenAi | ProviderKind::DeepSeek | ProviderKind::OpenAiCompatible => {
                let default_base = match profile.provider {
                    ProviderKind::DeepSeek => "https://api.deepseek.com/v1",
                    _ => "https://api.openai.com/v1",
                };
                Some(Arc::new(OpenAiProvider::new(
                    key,
                    profile
                        .base_url
                        .clone()
                        .unwrap_or_else(|| default_base.to_string()),
                )))
            }
            ProviderKind::Gemini => Some(Arc::new(GeminiProvider::new(key, profile.base_url.clone()))),
        }
    }
}
