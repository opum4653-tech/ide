use dashmap::DashMap;

#[derive(Default)]
pub struct Blackboard {
    notes: DashMap<String, String>,
}

impl Blackboard {
    pub fn post(&self, key: impl Into<String>, value: impl Into<String>) {
        self.notes.insert(key.into(), value.into());
    }

    pub fn get(&self, key: &str) -> Option<String> {
        self.notes.get(key).map(|v| v.value().clone())
    }

    pub fn dump_summary(&self) -> String {
        let mut lines = Vec::new();
        for entry in self.notes.iter() {
            lines.push(format!("[{}] {}", entry.key(), entry.value()));
        }
        lines.join("\n")
    }
}
