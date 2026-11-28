use std::collections::HashMap;

#[derive(Debug, Default)]
pub struct LoopGuard {
    failures: HashMap<String, usize>,
}

impl LoopGuard {
    /// Returns `true` if the same tool+input signature failed 3+ times consecutively.
    pub fn record(&mut self, tool_name: &str, input_key: &str, is_error: bool) -> bool {
        let sig = format!("{tool_name}:{input_key}");
        if !is_error {
            self.failures.remove(&sig);
            return false;
        }
        let count = self.failures.entry(sig).or_insert(0);
        *count += 1;
        *count >= 3
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn trips_after_three_consecutive_failures_and_resets_on_success() {
        let mut g = LoopGuard::default();
        assert!(!g.record("read_file", "a", true));
        assert!(!g.record("read_file", "a", true));
        assert!(g.record("read_file", "a", true));
        assert!(!g.record("read_file", "a", false));
        assert!(!g.record("read_file", "a", true));
    }
}
