use std::sync::atomic::{AtomicU64, Ordering};

#[derive(Debug, Default)]
pub struct MetricsCollector {
    pub total_input_tokens: AtomicU64,
    pub total_output_tokens: AtomicU64,
    pub total_tool_calls: AtomicU64,
    pub failed_tool_calls: AtomicU64,
}

impl MetricsCollector {
    pub fn record_tokens(&self, input: u64, output: u64) {
        self.total_input_tokens.fetch_add(input, Ordering::Relaxed);
        self.total_output_tokens.fetch_add(output, Ordering::Relaxed);
    }

    pub fn record_tool_call(&self, is_error: bool) {
        self.total_tool_calls.fetch_add(1, Ordering::Relaxed);
        if is_error {
            self.failed_tool_calls.fetch_add(1, Ordering::Relaxed);
        }
    }
}
