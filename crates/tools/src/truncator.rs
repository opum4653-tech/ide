/// Keeps head and tail of huge tool outputs so LLM context is never blown up.
pub fn truncate_output(raw: &str, max_chars: usize) -> String {
    if raw.len() <= max_chars {
        return raw.to_string();
    }
    let head_len = max_chars / 2;
    let tail_len = max_chars / 2;
    let head = &raw[..raw.floor_char_boundary(head_len)];
    let tail_start = raw.ceil_char_boundary(raw.len().saturating_sub(tail_len));
    let tail = &raw[tail_start..];
    format!(
        "{head}\n\n... [truncated {} chars] ...\n\n{tail}",
        raw.len().saturating_sub(head.len() + tail.len())
    )
}
