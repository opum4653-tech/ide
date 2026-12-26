use napi_derive::napi;
use regex::Regex;
use std::sync::OnceLock;

#[napi(object)]
pub struct ScrubSecretsResult {
    pub text: String,
    pub redacted_count: u32,
}

struct SecretRule {
    label: &'static str,
    re: Regex,
}

fn builtin_rules() -> &'static [SecretRule] {
    static RULES: OnceLock<Vec<SecretRule>> = OnceLock::new();
    RULES.get_or_init(|| {
        vec![
            SecretRule {
                label: "ANTHROPIC_KEY",
                re: Regex::new(r"\bsk-ant-[A-Za-z0-9_-]{20,}\b").expect("valid anthropic regex"),
            },
            SecretRule {
                label: "OPENAI_KEY",
                re: Regex::new(r"\bsk-(?:proj-|svcacct-)?[A-Za-z0-9_-]{24,}\b").expect("valid openai regex"),
            },
            SecretRule {
                label: "GITHUB_TOKEN",
                re: Regex::new(r"\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{25,}\b").expect("valid github regex"),
            },
            SecretRule {
                label: "AWS_ACCESS_KEY",
                re: Regex::new(r"\bAKIA[0-9A-Z]{16}\b").expect("valid aws regex"),
            },
            SecretRule {
                label: "GOOGLE_API_KEY",
                re: Regex::new(r"\bAIza[0-9A-Za-z\-_]{30,}\b").expect("valid google regex"),
            },
            SecretRule {
                label: "BEARER_JWT",
                re: Regex::new(r"(?i)\bBearer\s+eyJ[A-Za-z0-9\-_]+\.[A-Za-z0-9\-_]+\.[A-Za-z0-9\-_]+\b")
                    .expect("valid bearer regex"),
            },
            SecretRule {
                label: "PRIVATE_KEY",
                re: Regex::new(r"(?s)-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----.*?-----END [A-Z0-9 ]*PRIVATE KEY-----")
                    .expect("valid private key regex"),
            },
        ]
    })
}

pub fn scrub_secrets_sync(input: &str, extra_patterns: Option<&[String]>) -> ScrubSecretsResult {
    let mut text = input.to_string();
    let mut redacted_count = 0u32;

    for rule in builtin_rules() {
        let mut count_for_rule = 0u32;
        let replacement = format!("[REDACTED:{}]", rule.label);
        let replaced = rule.re.replace_all(&text, |_: &regex::Captures| {
            count_for_rule = count_for_rule.saturating_add(1);
            replacement.as_str()
        });
        if count_for_rule > 0 {
            redacted_count = redacted_count.saturating_add(count_for_rule);
            text = replaced.into_owned();
        }
    }

    if let Some(extras) = extra_patterns {
        for (idx, raw) in extras.iter().enumerate() {
            let trimmed = raw.trim();
            if trimmed.is_empty() {
                continue;
            }
            let Ok(re) = Regex::new(trimmed) else {
                continue;
            };
            let mut count_for_rule = 0u32;
            let replacement = format!("[REDACTED:CUSTOM_{}]", idx + 1);
            let replaced = re.replace_all(&text, |caps: &regex::Captures| {
                let m = caps.get(0).map(|m| m.as_str()).unwrap_or("");
                if m.is_empty() {
                    return String::new();
                }
                count_for_rule = count_for_rule.saturating_add(1);
                replacement.clone()
            });
            if count_for_rule > 0 {
                redacted_count = redacted_count.saturating_add(count_for_rule);
                text = replaced.into_owned();
            }
        }
    }

    ScrubSecretsResult {
        text,
        redacted_count,
    }
}
