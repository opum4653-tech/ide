use protocol::{ContentBlock, Message};

/// Fast deterministic token estimator (~3.8 chars/token + per-message framing overhead).
pub fn estimate_text_tokens(text: &str) -> u64 {
    ((text.len() as f64) / 3.8).ceil() as u64 + 1
}

pub fn estimate_messages_tokens(system_prompt: &str, messages: &[Message]) -> u64 {
    let mut total = estimate_text_tokens(system_prompt) + 16;
    for msg in messages {
        total += 6;
        for block in &msg.content {
            match block {
                ContentBlock::Text { text } => total += estimate_text_tokens(text),
                ContentBlock::Thinking { thinking, .. } => total += estimate_text_tokens(thinking),
                ContentBlock::ToolUse { name, input, .. } => {
                    total += estimate_text_tokens(name) + estimate_text_tokens(&input.to_string());
                }
                ContentBlock::ToolResult { content, .. } => total += estimate_text_tokens(content),
                ContentBlock::Image { .. } => total += 1024,
            }
        }
    }
    total
}
