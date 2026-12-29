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
        let (profile, param_args) = build_seatbelt_profile(args, &cwd);
        let mut cmd = Command::new("/usr/bin/sandbox-exec");
        cmd.arg("-p").arg(profile);
        for (k, v) in param_args {
            cmd.arg(format!("-D{k}={v}"));
        }
        scrub_command_env(&mut cmd);
        let status = cmd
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
        scrub_command_env(&mut cmd);
        cmd.args(&args.command[1..]).current_dir(&cwd);
        if let Err(err) = apply_linux_landlock(args, &cwd) {
            eprintln!("sandbox: landlock failed (fail-closed): {err}");
            return 3;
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
        eprintln!("sandbox: unsupported Unix platform (fail-closed)");
        return 3;
    }
}

fn scrub_command_env(cmd: &mut Command) {
    cmd.env_clear();
    for key in [
        "PATH", "HOME", "USER", "LOGNAME", "SHELL", "LANG", "LC_ALL", "LC_CTYPE",
        "TERM", "TMPDIR", "TMP", "TEMP", "XDG_RUNTIME_DIR", "NO_COLOR", "COLORTERM",
    ] {
        if let Ok(val) = std::env::var(key) {
            cmd.env(key, val);
        }
    }
}

#[cfg(target_os = "macos")]
fn build_seatbelt_profile(args: &CliArgs, workspace: &std::path::Path) -> (String, Vec<(String, String)>) {
    let mut rules = String::from("(version 1)\n(allow default)\n(deny file-write*)\n");
    let mut params = Vec::new();
    if args.network == NetworkPolicy::Off {
        rules.push_str("(deny network*)\n");
    }
    if args.mode == SandboxMode::WorkspaceWrite {
        let key = "WS_DIR".to_string();
        rules.push_str("(allow file-write* (subpath (param \"WS_DIR\")))\n");
        params.push((key, workspace.to_string_lossy().into_owned()));
    }
    for (idx, dir) in args.allow_write.iter().enumerate() {
        let key = format!("ALLOW_WRITE_{idx}");
        rules.push_str(&format!("(allow file-write* (subpath (param \"{key}\")))\n"));
        params.push((key, dir.to_string_lossy().into_owned()));
    }
    (rules, params)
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
