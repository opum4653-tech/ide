pub mod approvals;
pub mod events;
pub mod messages;
pub mod rpc;
pub mod tool;

pub const AGENT_PROTOCOL_VERSION: u32 = 1;

pub use approvals::{ApprovalDecision, ApprovalKind, ApprovalRequest, ApprovalResponse};
pub use events::{AgentEvent, SubagentStatus};
pub use messages::{ContentBlock, Message, Role, TokenUsage};
pub use rpc::{RpcEnvelope, RpcErrorBody, RpcId};
pub use tool::{ToolCall, ToolDefinition, ToolOutput};
