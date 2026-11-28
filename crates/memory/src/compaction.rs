use protocol::{ContentBlock, Message, Role};

/// Compacts older tool outputs and middle turns when token usage exceeds threshold.
pub fn compact_messages_if_needed(
    system_prompt: &str,
    messages: &mut Vec<Message>,
    max_tokens: u64,
    threshold_ratio: f32,
) -> Option<(u64, u64)> {
    let before = llm::estimate_messages_tokens(system_prompt, messages);
    let trigger = ((max_tokens as f32) * threshold_ratio) as u64;
    if before < trigger || messages.len() <= 6 {
        return None;
    }

    let keep_tail = 4usize;
    let split_idx = messages.len().saturating_sub(keep_tail);
    let mut summary_lines = Vec::new();
    for msg in &messages[..split_idx] {
        let role = match msg.role {
            Role::User => "User",
            Role::Assistant => "Assistant",
            Role::Tool => "Tool",
            Role::System => "System",
        };
        let snippet: String = msg
            .content
            .iter()
            .filter_map(|b| match b {
                ContentBlock::Text { text } => Some(text.chars().take(160).collect::<String>()),
                ContentBlock::ToolUse { name, .. } => Some(format!("[called tool: {name}]")),
                ContentBlock::ToolResult { content, is_error, .. } => Some(format!(
                    "[tool result ({}): {}]",
                    if *is_error { "err" } else { "ok" },
                    content.chars().take(100).collect::<String>()
                )),
                _ => None,
            })
            .collect::<Vec<_>>()
            .join(" ");
        if !snippet.is_empty() {
            summary_lines.push(format!("- {role}: {snippet}"));
        }
    }

    let compacted_msg = Message::text(
        Role::System,
        format!(
            "[Compacted earlier conversation summary]\n{}",
            summary_lines.join("\n")
        ),
    );
    let tail = messages.split_off(split_idx);
    messages.clear();
    messages.push(compacted_msg);
    messages.extend(tail);

    let after = llm::estimate_messages_tokens(system_prompt, messages);
    Some((before, after))
}
