use dashmap::DashMap;
use protocol::{ApprovalDecision, ApprovalKind, ApprovalRequest, ApprovalResponse};
use serde_json::Value;
use tokio::sync::oneshot;
use uuid::Uuid;

#[derive(Default)]
pub struct ApprovalGate {
    pending: DashMap<String, oneshot::Sender<ApprovalDecision>>,
}

impl ApprovalGate {
    pub fn create_request(
        &self,
        kind: ApprovalKind,
        title: impl Into<String>,
        detail: impl Into<String>,
        metadata: Value,
    ) -> (ApprovalRequest, oneshot::Receiver<ApprovalDecision>) {
        let request_id = Uuid::new_v4().to_string();
        let (tx, rx) = oneshot::channel();
        self.pending.insert(request_id.clone(), tx);
        let req = ApprovalRequest {
            request_id,
            kind,
            title: title.into(),
            detail: detail.into(),
            metadata,
        };
        (req, rx)
    }

    pub fn resolve(&self, resp: ApprovalResponse) -> bool {
        if let Some((_, tx)) = self.pending.remove(&resp.request_id) {
            let _ = tx.send(resp.decision);
            return true;
        }
        false
    }
}
