use crate::{CliArgs, NetworkPolicy, SandboxMode};
use std::process::Command;

pub fn run_sandbox(args: &CliArgs) -> i32 {
    if args.cleanup_logon_acl.is_some() {
        return 0;
    }
    if args.command.is_empty() {
        eprintln!("sandbox: missing command after '--'");
        return 2;
    }
    let cwd = args
        .workspace
        .clone()
        .unwrap_or_else(|| std::env::current_dir().unwrap_or_else(|_| ".".into()));

    #[cfg(target_os = "macos")]
    {
        let profile = build_seatbelt_profile(args, &cwd);
        let status = Command::new("/usr/bin/sandbox-exec")
            .arg("-p")
            .arg(profile)
            .args(&args.command)
            .current_dir(&cwd)
            .status();
        return match status {
            Ok(s) => s.code().unwrap_or(1),
            Err(e) => {
                eprintln!("sandbox: sandbox-exec failed: {e}");
                4
            }
        };
    }

    #[cfg(target_os = "linux")]
    {
        let mut cmd = Command::new(&args.command[0]);
        cmd.args(&args.command[1..]).current_dir(&cwd);
        if let Err(err) = apply_linux_landlock(args, &cwd) {
            eprintln!("sandbox: landlock warning (falling back cleanly): {err}");
        }
        return match cmd.status() {
            Ok(s) => s.code().unwrap_or(1),
            Err(e) => {
                eprintln!("sandbox: exec failed: {e}");
                4
            }
        };
    }

    #[cfg(not(any(target_os = "macos", target_os = "linux")))]
    {
        let status = Command::new(&args.command[0])
            .args(&args.command[1..])
            .current_dir(&cwd)
            .status();
        match status {
            Ok(s) => s.code().unwrap_or(1),
            Err(_) => 4,
        }
    }
}

#[cfg(target_os = "macos")]
fn build_seatbelt_profile(args: &CliArgs, workspace: &std::path::Path) -> String {
    let mut rules = String::from("(version 1)\n(allow default)\n(deny file-write*)\n");
    if args.network == NetworkPolicy::Off {
        rules.push_str("(deny network*)\n");
    }
    if args.mode == SandboxMode::WorkspaceWrite {
        rules.push_str(&format!("(allow file-write* (subpath \"{}\"))\n", workspace.display()));
    }
    for dir in &args.allow_write {
        rules.push_str(&format!("(allow file-write* (subpath \"{}\"))\n", dir.display()));
    }
    rules
}

#[cfg(target_os = "linux")]
fn apply_linux_landlock(args: &CliArgs, workspace: &std::path::Path) -> Result<(), Box<dyn std::error::Error>> {
    use landlock::{Access, AccessFs, PathBeneath, PathFd, Ruleset, RulesetAttr, RulesetCreatedAttr, ABI};
    let abi = ABI::V3;
    let mut ruleset = Ruleset::default()
        .handle_access(AccessFs::from_all(abi))?
        .create()?;
    ruleset = ruleset.add_rule(PathBeneath::new(PathFd::new("/")?, AccessFs::from_read(abi)))?;
    if args.mode == SandboxMode::WorkspaceWrite {
        if let Ok(fd) = PathFd::new(workspace) {
            ruleset = ruleset.add_rule(PathBeneath::new(fd, AccessFs::from_all(abi)))?;
        }
    }
    for dir in &args.allow_write {
        if let Ok(fd) = PathFd::new(dir) {
            ruleset = ruleset.add_rule(PathBeneath::new(fd, AccessFs::from_all(abi)))?;
        }
    }
    ruleset.restrict_self()?;
    Ok(())
}
