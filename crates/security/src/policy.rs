use std::collections::HashSet;

use parking_lot::RwLock;
use protocol::ApprovalKind;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum PolicyDecision {
    Allow,
    Ask,
    Deny,
}

#[derive(Debug, Default)]
pub struct SecurityPolicy {
    session_allowed_tools: RwLock<HashSet<String>>,
    always_allowed_tools: RwLock<HashSet<String>>,
}

impl SecurityPolicy {
    pub fn check_tool(&self, tool_name: &str, kind: Option<ApprovalKind>) -> PolicyDecision {
        let Some(_) = kind else {
            return PolicyDecision::Allow;
        };
        if self.always_allowed_tools.read().contains(tool_name)
            || self.session_allowed_tools.read().contains(tool_name)
        {
            return PolicyDecision::Allow;
        }
        PolicyDecision::Ask
    }

    pub fn allow_session(&self, tool_name: impl Into<String>) {
        self.session_allowed_tools.write().insert(tool_name.into());
    }

    pub fn allow_always(&self, tool_name: impl Into<String>) {
        self.always_allowed_tools.write().insert(tool_name.into());
    }
}
