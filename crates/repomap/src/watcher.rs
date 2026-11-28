use std::path::PathBuf;
use std::time::Duration;

use anyhow::Result;
use notify_debouncer_mini::new_debouncer;
use tokio::sync::mpsc;

pub fn start_workspace_watcher(
    root: PathBuf,
    tx: mpsc::UnboundedSender<Vec<PathBuf>>,
) -> Result<notify_debouncer_mini::Debouncer<notify_debouncer_mini::notify::RecommendedWatcher>> {
    let mut debouncer = new_debouncer(
        Duration::from_millis(350),
        move |res: Result<Vec<notify_debouncer_mini::DebouncedEvent>, notify_debouncer_mini::notify::Error>| {
            if let Ok(events) = res {
                let paths: Vec<PathBuf> = events.into_iter().map(|e| e.path).collect();
                if !paths.is_empty() {
                    let _ = tx.send(paths);
                }
            }
        },
    )?;
    debouncer
        .watcher()
        .watch(&root, notify_debouncer_mini::notify::RecursiveMode::Recursive)?;
    Ok(debouncer)
}
