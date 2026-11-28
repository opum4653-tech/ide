#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum CommandRisk {
    Safe,
    RequiresApproval,
    Blocked,
}

pub fn assess_command(cmd: &str) -> CommandRisk {
    let lower = cmd.to_ascii_lowercase();
    let blocked_patterns = [
        "rm -rf /",
        "rm -rf /*",
        "format c:",
        "mkfs.",
        ":(){ :|:& };:",
        "dd if=/dev/zero of=/dev/sd",
    ];
    if blocked_patterns.iter().any(|p| lower.contains(p)) {
        return CommandRisk::Blocked;
    }

    let safe_prefixes = [
        "cargo test",
        "cargo check",
        "cargo build",
        "git status",
        "git diff",
        "git log",
        "npm test",
        "npm run build",
        "pnpm test",
        "ls",
        "dir",
        "pwd",
    ];
    if safe_prefixes.iter().any(|p| lower.trim_start().starts_with(p)) {
        return CommandRisk::Safe;
    }

    CommandRisk::RequiresApproval
}
