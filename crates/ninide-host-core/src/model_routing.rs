use serde::{Deserialize, Serialize};

const CONTEXT_RESERVE_TOKENS: u64 = 2_000;
const COMPLEX_PROMPT_TOKENS: u64 = 400;

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ModelRouteRequest {
    pub prompt: String,
    #[serde(default)]
    pub session_provider_id: Option<String>,
    #[serde(default)]
    pub context_tokens: u64,
    #[serde(default)]
    pub requires_images: bool,
    pub candidates: Vec<ModelRouteCandidate>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ModelRouteCandidate {
    pub provider_id: String,
    pub model_id: String,
    pub context_window: Option<u64>,
    #[serde(default)]
    pub reasoning: bool,
    #[serde(default)]
    pub input: Vec<String>,
    pub cost: Option<ModelRouteCost>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ModelRouteCost {
    pub input: Option<f64>,
    pub output: Option<f64>,
}

#[derive(Debug, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ModelRouteResult {
    pub provider_id: String,
    pub model_id: String,
    pub reason: String,
}

pub fn route(request: ModelRouteRequest) -> Result<ModelRouteResult, String> {
    let mut candidates: Vec<&ModelRouteCandidate> = request
        .candidates
        .iter()
        .filter(|candidate| {
            !candidate.provider_id.trim().is_empty()
                && !candidate.model_id.trim().is_empty()
                && request
                    .session_provider_id
                    .as_ref()
                    .map_or(true, |provider_id| {
                        candidate.provider_id.as_str() == provider_id.as_str()
                    })
                && supports_input(candidate, "text")
                && (!request.requires_images || supports_input(candidate, "image"))
        })
        .collect();
    if candidates.is_empty() {
        let message = match request.session_provider_id.as_deref() {
            Some(provider_id) if request.requires_images => {
                format!("No image-capable model is available for session provider {provider_id}")
            }
            Some(provider_id) => {
                format!("No compatible models are available for session provider {provider_id}")
            }
            None if request.requires_images => {
                "No configured model supports image input".to_string()
            }
            None => "No configured models are available for Auto mode".to_string(),
        };
        return Err(message);
    }

    let prompt_tokens = estimate_tokens(&request.prompt);
    let required_context = request
        .context_tokens
        .saturating_add(prompt_tokens)
        .saturating_add(CONTEXT_RESERVE_TOKENS);
    let context_sufficient: Vec<_> = candidates
        .iter()
        .copied()
        .filter(|candidate| {
            candidate
                .context_window
                .map_or(true, |window| window >= required_context)
        })
        .collect();
    let used_context_fallback = context_sufficient.is_empty();
    if !used_context_fallback {
        candidates = context_sufficient;
    }

    let complex = is_complex_prompt(&request.prompt, prompt_tokens);
    let reasoning_available = complex && candidates.iter().any(|candidate| candidate.reasoning);
    if reasoning_available {
        candidates.retain(|candidate| candidate.reasoning);
    } else if !complex && candidates.iter().any(|candidate| !candidate.reasoning) {
        candidates.retain(|candidate| !candidate.reasoning);
    }

    candidates.sort_by(|left, right| {
        let context_or_cost_order = if used_context_fallback {
            right
                .context_window
                .unwrap_or(0)
                .cmp(&left.context_window.unwrap_or(0))
        } else {
            compare_cost(left, right).then_with(|| {
                left.context_window
                    .unwrap_or(u64::MAX)
                    .cmp(&right.context_window.unwrap_or(u64::MAX))
            })
        };
        context_or_cost_order
            .then_with(|| left.provider_id.cmp(&right.provider_id))
            .then_with(|| left.model_id.cmp(&right.model_id))
    });

    let selected = candidates[0];
    let reason = if used_context_fallback {
        "selected the model with the largest available context window"
    } else if reasoning_available {
        "selected a reasoning-capable model for a complex request"
    } else if request.requires_images {
        "selected the lowest-cost configured model that supports image input"
    } else {
        "selected the lowest-cost suitable configured model"
    };

    Ok(ModelRouteResult {
        provider_id: selected.provider_id.clone(),
        model_id: selected.model_id.clone(),
        reason: reason.to_string(),
    })
}

fn supports_input(candidate: &ModelRouteCandidate, kind: &str) -> bool {
    if candidate.input.is_empty() {
        kind == "text"
    } else {
        candidate.input.iter().any(|input| input == kind)
    }
}

fn estimate_tokens(text: &str) -> u64 {
    (text.chars().count() as u64).saturating_add(3) / 4
}

fn is_complex_prompt(prompt: &str, estimated_tokens: u64) -> bool {
    if estimated_tokens >= COMPLEX_PROMPT_TOKENS
        || prompt.contains("```")
        || prompt.lines().count() >= 10
    {
        return true;
    }

    let lower = prompt.to_lowercase();
    [
        "debug",
        "refactor",
        "architecture",
        "implement",
        "migrate",
        "optimize",
        "analyz",
        "design",
        "plan",
        "সমস্যা",
        "সমাধান",
        "কোড",
        "তৈরি",
        "বিশ্লেষ",
        "পরিকল্পনা",
        "ডিজাইন",
    ]
    .iter()
    .any(|keyword| lower.contains(keyword))
}

fn compare_cost(left: &ModelRouteCandidate, right: &ModelRouteCandidate) -> std::cmp::Ordering {
    fn total_cost(candidate: &ModelRouteCandidate) -> Option<f64> {
        let cost = candidate.cost.as_ref()?;
        let input = cost.input?;
        let output = cost.output?;
        let total = input + output;
        (total.is_finite() && total >= 0.0).then_some(total)
    }

    match (total_cost(left), total_cost(right)) {
        (Some(left), Some(right)) => left.total_cmp(&right),
        (Some(_), None) => std::cmp::Ordering::Less,
        (None, Some(_)) => std::cmp::Ordering::Greater,
        (None, None) => std::cmp::Ordering::Equal,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn candidate(
        provider_id: &str,
        model_id: &str,
        context_window: u64,
        reasoning: bool,
        input: &[&str],
        input_cost: f64,
        output_cost: f64,
    ) -> ModelRouteCandidate {
        ModelRouteCandidate {
            provider_id: provider_id.to_string(),
            model_id: model_id.to_string(),
            context_window: Some(context_window),
            reasoning,
            input: input.iter().map(|value| (*value).to_string()).collect(),
            cost: Some(ModelRouteCost {
                input: Some(input_cost),
                output: Some(output_cost),
            }),
        }
    }

    #[test]
    fn selects_reasoning_model_for_complex_prompt() {
        let result = route(ModelRouteRequest {
            prompt: "Please debug and refactor this module".to_string(),
            session_provider_id: None,
            context_tokens: 0,
            requires_images: false,
            candidates: vec![
                candidate("local", "fast", 32_000, false, &["text"], 0.1, 0.1),
                candidate("local", "reasoning", 64_000, true, &["text"], 0.5, 0.5),
            ],
        })
        .unwrap();

        assert_eq!(result.model_id, "reasoning");
        assert!(result.reason.contains("reasoning-capable"));
    }

    #[test]
    fn selects_lowest_cost_suitable_model_for_simple_prompt() {
        let result = route(ModelRouteRequest {
            prompt: "Hi".to_string(),
            session_provider_id: None,
            context_tokens: 0,
            requires_images: false,
            candidates: vec![
                candidate("local", "expensive", 64_000, false, &["text"], 1.0, 1.0),
                candidate("local", "cheap", 32_000, false, &["text"], 0.1, 0.1),
            ],
        })
        .unwrap();

        assert_eq!(result.model_id, "cheap");
    }

    #[test]
    fn allows_empty_seed_prompts() {
        let result = route(ModelRouteRequest {
            prompt: String::new(),
            session_provider_id: None,
            context_tokens: 0,
            requires_images: false,
            candidates: vec![candidate(
                "local",
                "default",
                32_000,
                false,
                &["text"],
                0.1,
                0.1,
            )],
        })
        .unwrap();

        assert_eq!(result.model_id, "default");
    }

    #[test]
    fn selects_image_capable_model_for_image_prompt() {
        let result = route(ModelRouteRequest {
            prompt: String::new(),
            session_provider_id: None,
            context_tokens: 0,
            requires_images: true,
            candidates: vec![
                candidate("local", "text-only", 32_000, false, &["text"], 0.1, 0.1),
                candidate("local", "vision", 32_000, false, &["text", "image"], 0.5, 0.5),
            ],
        })
        .unwrap();

        assert_eq!(result.model_id, "vision");
    }

    #[test]
    fn chooses_largest_context_when_no_candidate_fits() {
        let result = route(ModelRouteRequest {
            prompt: "short".to_string(),
            session_provider_id: None,
            context_tokens: 100_000,
            requires_images: false,
            candidates: vec![
                candidate("local", "small", 32_000, false, &["text"], 0.1, 0.1),
                candidate("local", "large", 128_000, false, &["text"], 0.5, 0.5),
            ],
        })
        .unwrap();

        assert_eq!(result.model_id, "large");
        assert!(result.reason.contains("largest available context"));
    }

    #[test]
    fn keeps_an_existing_session_within_its_provider() {
        let result = route(ModelRouteRequest {
            prompt: "Hi".to_string(),
            session_provider_id: Some("current".to_string()),
            context_tokens: 0,
            requires_images: false,
            candidates: vec![
                candidate("current", "compatible", 32_000, false, &["text"], 1.0, 1.0),
                candidate("other", "cheapest", 32_000, false, &["text"], 0.1, 0.1),
            ],
        })
        .unwrap();

        assert_eq!(result.provider_id, "current");
        assert_eq!(result.model_id, "compatible");
    }
}
