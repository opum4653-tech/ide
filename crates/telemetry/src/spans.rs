use chrono::{DateTime, Utc};
use dashmap::DashMap;
use serde::{Deserialize, Serialize};
use uuid::Uuid;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum SpanKind {
    Turn,
    LlmCall,
    Subagent,
    ToolCall,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SpanNode {
    pub id: String,
    pub parent_id: Option<String>,
    pub kind: SpanKind,
    pub name: String,
    pub started_at: DateTime<Utc>,
    pub ended_at: Option<DateTime<Utc>>,
    pub ok: Option<bool>,
}

#[derive(Debug, Default)]
pub struct SpanTree {
    nodes: DashMap<String, SpanNode>,
}

impl SpanTree {
    pub fn start(&self, kind: SpanKind, name: impl Into<String>, parent_id: Option<String>) -> String {
        let id = Uuid::new_v4().to_string();
        self.nodes.insert(
            id.clone(),
            SpanNode {
                id: id.clone(),
                parent_id,
                kind,
                name: name.into(),
                started_at: Utc::now(),
                ended_at: None,
                ok: None,
            },
        );
        id
    }

    pub fn finish(&self, id: &str, ok: bool) {
        if let Some(mut node) = self.nodes.get_mut(id) {
            node.ended_at = Some(Utc::now());
            node.ok = Some(ok);
        }
    }

    pub fn snapshot(&self) -> Vec<SpanNode> {
        self.nodes.iter().map(|e| e.value().clone()).collect()
    }
}
