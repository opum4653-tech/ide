use std::collections::HashMap;

use protocol::ToolCall;
use serde_json::Value;

/// Accumulates partial streamed tool-call JSON fragments by index.
#[derive(Debug, Default)]
pub struct ToolCallAssembler {
    entries: HashMap<usize, PartialToolCall>,
}

#[derive(Debug, Default)]
struct PartialToolCall {
    id: String,
    name: String,
    args_buf: String,
}

impl ToolCallAssembler {
    pub fn push_delta(&mut self, index: usize, id: Option<&str>, name: Option<&str>, args_delta: Option<&str>) {
        let entry = self.entries.entry(index).or_default();
        if let Some(id) = id {
            if !id.is_empty() {
                entry.id = id.to_string();
            }
        }
        if let Some(name) = name {
            if !name.is_empty() {
                entry.name = name.to_string();
            }
        }
        if let Some(delta) = args_delta {
            entry.args_buf.push_str(delta);
        }
    }

    pub fn finish(self) -> Vec<ToolCall> {
        let mut pairs: Vec<(usize, PartialToolCall)> = self.entries.into_iter().collect();
        pairs.sort_by_key(|(idx, _)| *idx);
        pairs
            .into_iter()
            .filter(|(_, p)| !p.name.is_empty())
            .map(|(_, p)| {
                let input = if p.args_buf.trim().is_empty() {
                    Value::Object(Default::default())
                } else {
                    serde_json::from_str::<Value>(&p.args_buf)
                        .unwrap_or_else(|_| Value::String(p.args_buf))
                };
                ToolCall {
                    id: p.id,
                    name: p.name,
                    input,
                }
            })
            .collect()
    }
}
