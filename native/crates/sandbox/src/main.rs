use clap::{Parser, ValueEnum};
use std::path::PathBuf;
use std::process;

#[cfg(unix)]
mod unix;
#[cfg(windows)]
mod windows;

#[derive(Debug, Clone, Copy, PartialEq, Eq, ValueEnum)]
pub enum SandboxMode {
    #[value(name = "read-only")]
    ReadOnly,
    #[value(name = "workspace-write")]
    WorkspaceWrite,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, ValueEnum)]
pub enum NetworkPolicy {
    Off,
    Inherit,
}

#[derive(Debug, Parser)]
#[command(name = "sandbox", about = "OS-level sandbox runner")]
pub struct CliArgs {
    #[arg(long, value_enum, default_value_t = SandboxMode::ReadOnly)]
    pub mode: SandboxMode,

    #[arg(long, value_enum, default_value_t = NetworkPolicy::Off)]
    pub network: NetworkPolicy,

    #[arg(long)]
    pub workspace: Option<PathBuf>,

    #[arg(long = "allow-write")]
    pub allow_write: Vec<PathBuf>,

    #[arg(long = "allow-read")]
    pub allow_read: Vec<PathBuf>,

    #[arg(long = "max-processes", default_value_t = 32)]
    pub max_processes: u32,

    #[arg(long = "max-memory-mb")]
    pub max_memory_mb: Option<u64>,

    #[arg(long = "max-job-memory-mb")]
    pub max_job_memory_mb: Option<u64>,

    #[arg(long = "cpu-time-ms")]
    pub cpu_time_ms: Option<u64>,

    #[arg(long = "timeout-ms")]
    pub timeout_ms: Option<u64>,

    #[arg(long = "cleanup-logon-acl")]
    pub cleanup_logon_acl: Option<PathBuf>,

    #[arg(last = true)]
    pub command: Vec<String>,
}

fn validate_limits(args: &CliArgs) -> Result<(), String> {
    if args.max_processes < 1 {
        return Err("invalid --max-processes".to_string());
    }
    if matches!(args.max_memory_mb, Some(0)) {
        return Err("invalid --max-memory-mb".to_string());
    }
    if matches!(args.max_job_memory_mb, Some(0)) {
        return Err("invalid --max-job-memory-mb".to_string());
    }
    if matches!(args.cpu_time_ms, Some(0)) {
        return Err("invalid --cpu-time-ms".to_string());
    }
    if matches!(args.timeout_ms, Some(0)) {
        return Err("invalid --timeout-ms".to_string());
    }
    Ok(())
}

fn run(args: CliArgs) -> i32 {
    if let Err(msg) = validate_limits(&args) {
        eprintln!("sandbox: {msg}");
        return 2;
    }

    #[cfg(windows)]
    {
        windows::run_sandbox(&args)
    }
    #[cfg(unix)]
    {
        unix::run_sandbox(&args)
    }
}

fn main() {
    let args = CliArgs::parse();
    process::exit(run(args));
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_windows_sandbox_flags_compatibly() {
        let args = CliArgs::try_parse_from([
            "sandbox",
            "--mode",
            "workspace-write",
            "--network",
            "off",
            "--workspace",
            "C:\\work",
            "--allow-write",
            "C:\\tmp",
            "--max-processes",
            "16",
            "--timeout-ms",
            "5000",
            "--",
            "cmd.exe",
            "/c",
            "echo ok",
        ])
        .expect("should parse flags");
        assert_eq!(args.mode, SandboxMode::WorkspaceWrite);
        assert_eq!(args.network, NetworkPolicy::Off);
        assert_eq!(args.max_processes, 16);
        assert_eq!(args.timeout_ms, Some(5000));
        assert_eq!(args.command, vec!["cmd.exe", "/c", "echo ok"]);
    }

    #[test]
    fn rejects_zero_resource_limits() {
        let args = CliArgs::try_parse_from(["sandbox", "--timeout-ms", "0", "--", "echo", "hi"])
            .expect("clap parses 0");
        assert!(validate_limits(&args).is_err());
    }
}
