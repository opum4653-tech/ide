use std::sync::OnceLock;

use regex::Regex;

static SECRET_PATTERNS: OnceLock<Vec<Regex>> = OnceLock::new();

fn patterns() -> &'static Vec<Regex> {
    SECRET_PATTERNS.get_or_init(|| {
        [
            r"sk-[A-Za-z0-9_-]{20,}",
            r"ghp_[A-Za-z0-9]{20,}",
            r"AIza[0-9A-Za-z_-]{20,}",
            r"AKIA[0-9A-Z]{16}",
            r"(?i)bearer\s+[A-Za-z0-9._-]{20,}",
        ]
        .iter()
        .filter_map(|p| Regex::new(p).ok())
        .collect()
    })
}

pub fn redact_secrets(input: &str) -> String {
    let mut out = input.to_string();
    for re in patterns() {
        out = re.replace_all(&out, "[REDACTED]").into_owned();
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn masks_api_keys_and_bearer_tokens() {
        let raw = "key=sk-1234567890abcdefghijklmno Authorization: Bearer my.secret.token.1234567890";
        let clean = redact_secrets(raw);
        assert!(!clean.contains("sk-1234567890"));
        assert!(!clean.contains("my.secret.token"));
        assert!(clean.contains("[REDACTED]"));
    }
}
