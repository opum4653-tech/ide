use std::time::Duration;

use anyhow::Result;
use tokio::time::sleep;

pub async fn with_backoff<T, F, Fut>(mut f: F, max_attempts: usize) -> Result<T>
where
    F: FnMut() -> Fut,
    Fut: std::future::Future<Output = Result<T>>,
{
    let mut attempt = 0usize;
    loop {
        attempt += 1;
        match f().await {
            Ok(val) => return Ok(val),
            Err(err) if attempt < max_attempts => {
                let delay_ms = 250u64 * (1u64 << attempt.min(5));
                tracing::warn!(attempt, delay_ms, error = %err, "LLM call failed, retrying");
                sleep(Duration::from_millis(delay_ms)).await;
            }
            Err(err) => return Err(err),
        }
    }
}
