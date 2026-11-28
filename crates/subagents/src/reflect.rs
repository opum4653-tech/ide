use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CandidateBranch {
    pub id: String,
    pub hypothesis: String,
    pub score: f64,
    pub verified: bool,
}

/// Selects the highest-scoring verified candidate branch (MCTS-inspired reflection).
pub fn select_best_branch(mut branches: Vec<CandidateBranch>) -> Option<CandidateBranch> {
    branches.sort_by(|a, b| {
        b.verified
            .cmp(&a.verified)
            .then_with(|| b.score.partial_cmp(&a.score).unwrap_or(std::cmp::Ordering::Equal))
    });
    branches.into_iter().next()
}
