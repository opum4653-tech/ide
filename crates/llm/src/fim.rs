use protocol::{Message, Role};

use crate::provider::LlmRequest;

/// Builds a Fill-in-the-Middle (FIM) / inline code completion request.
pub fn build_fim_request(
    model: String,
    file_path: &str,
    prefix: &str,
    suffix: &str,
    max_output_tokens: u64,
) -> LlmRequest {
    let system_prompt = "You are a precise inline code completion engine. Return ONLY the missing code that fits cleanly between <PREFIX> and <SUFFIX> without markdown fences or explanations.".to_string();
    let user_prompt = format!(
        "File: {file_path}\n<PREFIX>\n{prefix}\n</PREFIX>\n<SUFFIX>\n{suffix}\n</SUFFIX>"
    );
    LlmRequest {
        model,
        system_prompt,
        messages: vec![Message::text(Role::User, user_prompt)],
        tools: Vec::new(),
        max_output_tokens,
        enable_prompt_cache: false,
    }
}
