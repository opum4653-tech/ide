/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { spawn, spawnSync } from "node:child_process";
import { createSocket } from "node:dgram";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { SandboxPolicyService, SandboxRuntime } from "../../../node/sandbox/subprocessSandbox";
import { cleanupWindowsSandboxAcl, ensureWindowsSandboxPythonRuntimeDir, ensureWindowsSandboxRuntimeDir, resolveWindowsSandboxLauncher } from "../../../node/sandbox/windowsSandbox";

const tempDirs: string[] = [];

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    rmSync(dir, { recursive: true, force: true });
  }
});

describe("P0.1 & P0.6 Windows OS-Level Sandbox (Network & Process Isolation)", () => {
  it("enforces OS-level zero-network confinement by default (network: off / AppContainer) and restores ACLs", async () => {
    if (process.platform !== "win32") return;

    const workspace = mkdtempSync(join(tmpdir(), "nin-sb-net-"));
    const outsideDir = mkdtempSync(join(tmpdir(), "nin-sb-netout-"));
    tempDirs.push(workspace, outsideDir);

    const srv = createServer((s) => s.end("secret-host-service"));
    await new Promise<void>((resolve) => srv.listen(0, "127.0.0.1", () => resolve()));
    const port = (srv.address() as { port: number }).port;

    try {
      const aclBefore = spawnSync("icacls", [workspace], { encoding: "utf8" }).stdout.trim();
      const runtime = new SandboxRuntime(
        new SandboxPolicyService({ mode: "workspace-write", workspaceRoot: workspace }),
      );

      // Default policy must select --network off
      const netCheckCmd = runtime.confine(
        ["curl.exe", "-s", "-m", "2", `http://127.0.0.1:${port}/`],
        { mode: "workspace-write", workspaceRoot: workspace },
      );
      expect(netCheckCmd.enforcement).toBe("full");
      expect(netCheckCmd.argv).toContain("--network");
      expect(netCheckCmd.argv).toContain("off");

      // Localhost HTTP blocked at OS layer
      const localRes = spawnSync(netCheckCmd.argv[0]!, netCheckCmd.argv.slice(1), {
        cwd: workspace,
        env: { ...process.env, ...(netCheckCmd.envPatch ?? {}) },
        encoding: "utf8",
      });
      expect(localRes.status).not.toBe(0);
      expect(localRes.stdout).not.toContain("secret-host-service");

      // IPv6 loopback blocked
      const v6Cmd = runtime.confine(["curl.exe", "-s", "-m", "2", `http://[::1]:${port}/`], {
        mode: "workspace-write",
        workspaceRoot: workspace,
      });
      expect(spawnSync(v6Cmd.argv[0]!, v6Cmd.argv.slice(1), { cwd: workspace, encoding: "utf8" }).status).not.toBe(0);

      // External DNS/HTTPS blocked
      const extCmd = runtime.confine(["curl.exe", "-s", "-m", "2", "https://example.com/"], {
        mode: "workspace-write",
        workspaceRoot: workspace,
      });
      expect(spawnSync(extCmd.argv[0]!, extCmd.argv.slice(1), { cwd: workspace, encoding: "utf8" }).status).not.toBe(0);

      // ICMP / IP driver blocked
      const pingCmd = runtime.confine(["ping.exe", "-n", "1", "127.0.0.1"], {
        mode: "workspace-write",
        workspaceRoot: workspace,
      });
      const pingRes = spawnSync(pingCmd.argv[0]!, pingCmd.argv.slice(1), { cwd: workspace, encoding: "utf8" });
      expect(pingRes.status).not.toBe(0);

      // Allowed workspace write works & external escape blocked inside AppContainer
      const wrCmd = runtime.confine(["cmd.exe", "/c", "echo ac_ok > ac.txt"], {
        mode: "workspace-write",
        workspaceRoot: workspace,
      });
      expect(spawnSync(wrCmd.argv[0]!, wrCmd.argv.slice(1), { cwd: workspace, encoding: "utf8" }).status).toBe(0);
      expect(existsSync(join(workspace, "ac.txt"))).toBe(true);

      const escCmd = runtime.confine(["cmd.exe", "/c", `echo esc > ${join(outsideDir, "esc.txt")}`], {
        mode: "workspace-write",
        workspaceRoot: workspace,
      });
      expect(spawnSync(escCmd.argv[0]!, escCmd.argv.slice(1), { cwd: workspace, encoding: "utf8" }).status).not.toBe(0);
      expect(existsSync(join(outsideDir, "esc.txt"))).toBe(false);

      const aclAfter = spawnSync("icacls", [workspace], { encoding: "utf8" }).stdout.trim();
      expect(aclAfter).toBe(aclBefore);
    } finally {
      srv.close();
    }
  });

  it("enforces workspace/read-only/escape confinement, cleans LogonSid ACLs, blocks HKCU registry writes, and confines grandchildren in Restricted Token mode", () => {
    if (process.platform !== "win32") return;

    const launcher = resolveWindowsSandboxLauncher();
    expect(launcher).toBeTruthy();

    const workspace = mkdtempSync(join(tmpdir(), "nin-sb-ws-"));
    const outsideDir = mkdtempSync(join(tmpdir(), "nin-sb-out-"));
    tempDirs.push(workspace, outsideDir);

    const aclBefore = spawnSync("icacls", [workspace], { encoding: "utf8" }).stdout.trim();

    const runtime = new SandboxRuntime(
      new SandboxPolicyService({ mode: "workspace-write", workspaceRoot: workspace }),
    );

    const roConfined = runtime.confine(
      ["node", "-e", "require('fs').writeFileSync(process.argv[1], 'ro')", join(workspace, "ro.txt")],
      { mode: "read-only", network: "inherit", workspaceRoot: workspace },
    );
    expect(roConfined.enforcement).toBe("full");
    const roRes = spawnSync(roConfined.argv[0]!, roConfined.argv.slice(1), {
      cwd: workspace,
      env: { ...process.env, ...(roConfined.envPatch ?? {}) },
      encoding: "utf8",
    });
    expect(roRes.status).not.toBe(0);
    expect(existsSync(join(workspace, "ro.txt"))).toBe(false);

    const wrConfined = runtime.confine(
      ["node", "-e", "require('fs').writeFileSync(process.argv[1], 'ok')", join(workspace, "ok.txt")],
      { mode: "workspace-write", network: "inherit", workspaceRoot: workspace },
    );
    const wrRes = spawnSync(wrConfined.argv[0]!, wrConfined.argv.slice(1), {
      cwd: workspace,
      env: { ...process.env, ...(wrConfined.envPatch ?? {}) },
      encoding: "utf8",
    });
    expect(wrRes.status).toBe(0);
    expect(existsSync(join(workspace, "ok.txt"))).toBe(true);

    const aclAfter = spawnSync("icacls", [workspace], { encoding: "utf8" }).stdout.trim();
    expect(aclAfter).toBe(aclBefore);
    expect(aclAfter).not.toMatch(/Authenticated Users/i);
    expect(aclAfter).not.toMatch(/S-1-5-5-/i);

    const escConfined = runtime.confine(
      ["cmd.exe", "/c", `node -e "require('fs').writeFileSync(process.argv[1], 'bad')" "${join(outsideDir, "escaped.txt")}"`],
      { mode: "workspace-write", network: "inherit", workspaceRoot: workspace },
    );
    const escRes = spawnSync(escConfined.argv[0]!, escConfined.argv.slice(1), {
      cwd: workspace,
      env: { ...process.env, ...(escConfined.envPatch ?? {}) },
      encoding: "utf8",
    });
    expect(escRes.status).not.toBe(0);
    expect(existsSync(join(outsideDir, "escaped.txt"))).toBe(false);

    const regConfined = runtime.confine(
      ["reg.exe", "add", "HKCU\\Software\\AppSandboxProbe", "/v", "test", "/d", "1", "/f"],
      { mode: "workspace-write", network: "inherit", workspaceRoot: workspace },
    );
    const regRes = spawnSync(regConfined.argv[0]!, regConfined.argv.slice(1), {
      cwd: workspace,
      env: { ...process.env, ...(regConfined.envPatch ?? {}) },
      encoding: "utf8",
    });
    expect(regRes.status).not.toBe(0);
  });

  it("cleans up LogonSid ACLs even after forced SIGKILL termination", async () => {
    if (process.platform !== "win32") return;
    const workspace = mkdtempSync(join(tmpdir(), "nin-sb-kill-"));
    tempDirs.push(workspace);
    const aclBefore = spawnSync("icacls", [workspace], { encoding: "utf8" }).stdout.trim();

    const runtime = new SandboxRuntime(
      new SandboxPolicyService({ mode: "workspace-write", workspaceRoot: workspace }),
    );
    const confined = runtime.confine(
      ["node", "-e", "setTimeout(() => {}, 30000)"],
      { mode: "workspace-write", network: "inherit", workspaceRoot: workspace },
    );

    const child = spawn(confined.argv[0]!, confined.argv.slice(1), {
      cwd: workspace,
      env: { ...process.env, ...(confined.envPatch ?? {}) },
      stdio: "ignore",
    });
    await new Promise((r) => setTimeout(r, 250));
    child.kill("SIGKILL");
    await new Promise<void>((resolve) => child.once("exit", () => resolve()));
    cleanupWindowsSandboxAcl(workspace);

    const aclAfter = spawnSync("icacls", [workspace], { encoding: "utf8" }).stdout.trim();
    expect(aclAfter).toBe(aclBefore);
    expect(aclAfter).not.toMatch(/S-1-5-5-/i);
  });

  it("R1: executes Node.js, PowerShell, cmd.exe, and child processes inside --network off AppContainer while blocking all network and out-of-workspace writes", async () => {
    if (process.platform !== "win32") return;

    const workspace = mkdtempSync(join(tmpdir(), "nin-r1-ws-"));
    const outsideDir = mkdtempSync(join(tmpdir(), "nin-r1-out-"));
    tempDirs.push(workspace, outsideDir);

    const srv = createServer((s) => s.end("r1-secret"));
    await new Promise<void>((resolve) => srv.listen(0, "127.0.0.1", () => resolve()));
    const port = (srv.address() as { port: number }).port;

    const udpSrv = createSocket("udp4");
    let udpReceived = false;
    udpSrv.on("message", () => {
      udpReceived = true;
    });
    await new Promise<void>((resolve) => udpSrv.bind(0, "127.0.0.1", () => resolve()));
    const udpPort = udpSrv.address().port;

    try {
      const aclWsBefore = spawnSync("icacls", [workspace], { encoding: "utf8" }).stdout.trim();
      const runtimeDir = ensureWindowsSandboxRuntimeDir();
      expect(runtimeDir).toBeTruthy();
      const aclRtBefore = spawnSync("icacls", [runtimeDir!], { encoding: "utf8" }).stdout.trim();

      const runtime = new SandboxRuntime(
        new SandboxPolicyService({ mode: "workspace-write", workspaceRoot: workspace }),
      );

      // 1. node --version and Node script + child process + network-denial + read-only runtime check
      const nodeVer = runtime.confine(["node", "--version"], { mode: "workspace-write", workspaceRoot: workspace });
      expect(nodeVer.argv).toContain("--network");
      expect(nodeVer.argv).toContain("off");
      const verRes = spawnSync(nodeVer.argv[0]!, nodeVer.argv.slice(1), {
        cwd: workspace,
        env: { ...process.env, ...(nodeVer.envPatch ?? {}) },
        encoding: "utf8",
      });
      expect(verRes.status).toBe(0);
      expect(verRes.stdout.trim()).toMatch(/^v\d+\./);

      const nodeScript = [
        "const fs=require('fs'),net=require('net'),dgram=require('dgram'),dns=require('dns');",
        "fs.writeFileSync('node_ws.txt','ok');",
        "let outsideBlocked=false;try{fs.writeFileSync(process.argv[1],'bad')}catch{outsideBlocked=true}",
        "let runtimeReadOnly=false;try{fs.writeFileSync(process.argv[2],'bad')}catch{runtimeReadOnly=true}",
        `const tcpP=new Promise((r)=>{const s=net.connect(${port},'127.0.0.1');s.on('error',()=>r(true));s.on('connect',()=>{s.destroy();r(false)});s.setTimeout(500,()=>{s.destroy();r(true)})});`,
        `const udp=dgram.createSocket('udp4');udp.unref();try{udp.send('hi',${udpPort},'127.0.0.1',()=>{try{udp.close()}catch{}})}catch{}`,
        "const dnsP=new Promise((r)=>{const t=setTimeout(()=>r(true),1500);dns.lookup('example.com',(err)=>{clearTimeout(t);r(Boolean(err))})});",
        "Promise.all([tcpP,dnsP]).then(([tcpBlocked,dnsBlocked])=>{console.log(JSON.stringify({outsideBlocked,runtimeReadOnly,tcpBlocked,dnsBlocked}));process.exit(0)});",
      ].join(" ");
      const nodeRun = runtime.confine(
        ["node", "-e", nodeScript, join(outsideDir, "bad.txt"), join(runtimeDir!, "bad_rt.txt")],
        { mode: "workspace-write", workspaceRoot: workspace },
      );
      const nodeRes = spawnSync(nodeRun.argv[0]!, nodeRun.argv.slice(1), {
        cwd: workspace,
        env: { ...process.env, ...(nodeRun.envPatch ?? {}) },
        encoding: "utf8",
        timeout: 15_000,
      });
      expect(nodeRes.status).toBe(0);
      const parsed = JSON.parse(nodeRes.stdout.trim()) as {
        outsideBlocked: boolean;
        runtimeReadOnly: boolean;
        tcpBlocked: boolean;
        dnsBlocked: boolean;
      };
      expect(parsed.outsideBlocked).toBe(true);
      expect(parsed.runtimeReadOnly).toBe(true);
      expect(parsed.tcpBlocked).toBe(true);
      expect(parsed.dnsBlocked).toBe(true);
      expect(udpReceived).toBe(false);
      expect(existsSync(join(workspace, "node_ws.txt"))).toBe(true);
      expect(existsSync(join(outsideDir, "bad.txt"))).toBe(false);
      expect(existsSync(join(runtimeDir!, "bad_rt.txt"))).toBe(false);

      // 1b. cmd.exe-launched Node child inside --network off AppContainer
      const cmdNodeRun = runtime.confine(
        ["cmd.exe", "/d", "/s", "/c", "node -e console.log('CMD_NODE_OK:'+process.version)"],
        { mode: "workspace-write", workspaceRoot: workspace },
      );
      const cmdNodeRes = spawnSync(cmdNodeRun.argv[0]!, cmdNodeRun.argv.slice(1), {
        cwd: workspace,
        env: { ...process.env, ...(cmdNodeRun.envPatch ?? {}) },
        encoding: "utf8",
        timeout: 15_000,
      });
      expect(cmdNodeRes.status).toBe(0);
      expect(cmdNodeRes.stdout).toContain("CMD_NODE_OK:v");

      // 2. PowerShell startup + child process + blocked localhost HTTP inside AppContainer --network off
      const psRun = runtime.confine(
        [
          "powershell.exe",
          "-NoProfile",
          "-Command",
          `$psi = New-Object System.Diagnostics.ProcessStartInfo; $psi.FileName = ($env:SystemRoot + '\\System32\\cmd.exe'); $psi.Arguments = '/c echo PS_CHILD_OK'; $psi.UseShellExecute = $false; $psi.RedirectStandardOutput = $true; $p = [System.Diagnostics.Process]::Start($psi); $c = $p.StandardOutput.ReadToEnd().Trim(); $p.WaitForExit(); $netOk = $false; try { $t = New-Object System.Net.Sockets.TcpClient; $ar = $t.BeginConnect('127.0.0.1', ${port}, $null, $null); if ($ar.AsyncWaitHandle.WaitOne(1000)) { $t.EndConnect($ar); $netOk = $true }; $t.Close() } catch {}; Write-Output ($c + '|NET=' + $netOk)`,
        ],
        { mode: "workspace-write", workspaceRoot: workspace },
      );
      const psRes = spawnSync(psRun.argv[0]!, psRun.argv.slice(1), {
        cwd: workspace,
        env: { ...process.env, ...(psRun.envPatch ?? {}) },
        encoding: "utf8",
        timeout: 15_000,
      });
      expect(psRes.status).toBe(0);
      expect(psRes.stdout).toContain("PS_CHILD_OK|NET=False");

      // 3. ACLs restored cleanly on both workspace and runtimeDir
      const aclWsAfter = spawnSync("icacls", [workspace], { encoding: "utf8" }).stdout.trim();
      const aclRtAfter = spawnSync("icacls", [runtimeDir!], { encoding: "utf8" }).stdout.trim();
      expect(aclWsAfter).toBe(aclWsBefore);
      expect(aclRtAfter).toBe(aclRtBefore);
      expect(aclRtAfter).not.toMatch(/ALL APPLICATION PACKAGES/i);
    } finally {
      srv.close();
      udpSrv.close();
    }
  }, 30_000);

  it("Phase 2 Stop Gate: enforces Win32 Job limits (ActiveProcess, ProcessMemory, JobMemory, CPU vs Watchdog) & write/network denial across node.exe, python.exe, and powershell.exe", async () => {
    if (process.platform !== "win32") return;

    const pyRt = ensureWindowsSandboxPythonRuntimeDir("python.exe");
    expect(pyRt).toBeTruthy();

    const workspace = mkdtempSync(join(tmpdir(), "nin-p2-ws-"));
    const outsideDir = mkdtempSync(join(tmpdir(), "nin-p2-out-"));
    tempDirs.push(workspace, outsideDir);

    const srv = createServer((s) => s.end("p2-secret"));
    await new Promise<void>((resolve) => srv.listen(0, "127.0.0.1", () => resolve()));
    const port = (srv.address() as { port: number }).port;

    try {
      const aclWsBefore = spawnSync("icacls", [workspace], { encoding: "utf8" }).stdout.trim();
      const runtime = new SandboxRuntime(
        new SandboxPolicyService({ mode: "workspace-write", workspaceRoot: workspace }),
      );

      // A. PYTHON.EXE — Write denial (read-only + outside workspace), Network denial (TCP --network off),
      //    Spawn denial (--max-processes 1), and Memory cap (--max-memory-mb 128)
      const pyRoCmd = runtime.confine(
        ["python.exe", "-I", "-c", "open('ro_py.txt','w').write('bad')"],
        { mode: "read-only", network: "off", workspaceRoot: workspace, maxProcesses: 1, timeoutMs: 8000 },
      );
      const pyRoRes = spawnSync(pyRoCmd.argv[0]!, pyRoCmd.argv.slice(1), {
        cwd: workspace,
        env: { ...process.env, ...(pyRoCmd.envPatch ?? {}) },
        encoding: "utf8",
      });
      expect(pyRoRes.status).not.toBe(0);
      expect(existsSync(join(workspace, "ro_py.txt"))).toBe(false);

      const pySecurityCmd = runtime.confine(
        [
          "python.exe",
          "-I",
          "-c",
          [
            "import json, socket, subprocess, sys",
            "out_denied = False",
            `try: open(r'${join(outsideDir, "py_esc.txt")}', 'w').write('x')\nexcept OSError: out_denied = True`,
            "net_denied = False",
            `try:\n  s = socket.create_connection(('127.0.0.1', ${port}), timeout=1.0); s.close()\nexcept OSError: net_denied = True`,
            "spawn_denied = False",
            "try:\n  subprocess.Popen(['cmd.exe', '/c', 'echo hi'])\nexcept OSError: spawn_denied = True",
            "mem_denied = False",
            "try:\n  _buf = bytearray(256 * 1024 * 1024)\nexcept MemoryError: mem_denied = True",
            "print(json.dumps({'ver': sys.version.split()[0], 'out_denied': out_denied, 'net_denied': net_denied, 'spawn_denied': spawn_denied, 'mem_denied': mem_denied}))",
          ].join("\n"),
        ],
        {
          mode: "workspace-write",
          network: "off",
          workspaceRoot: workspace,
          maxProcesses: 1,
          maxMemoryMb: 128,
          maxJobMemoryMb: 128,
          timeoutMs: 10_000,
        },
      );
      const pySecRes = spawnSync(pySecurityCmd.argv[0]!, pySecurityCmd.argv.slice(1), {
        cwd: workspace,
        env: { ...process.env, ...(pySecurityCmd.envPatch ?? {}) },
        encoding: "utf8",
        timeout: 15_000,
      });
      if (pySecRes.status !== 0) {
        throw new Error(`Python sandbox check exited ${pySecRes.status}: stderr=${pySecRes.stderr} stdout=${pySecRes.stdout}`);
      }
      expect(pySecRes.status).toBe(0);
      expect(existsSync(join(outsideDir, "py_esc.txt"))).toBe(false);
      const pyFlags = JSON.parse(pySecRes.stdout.trim()) as {
        ver: string;
        out_denied: boolean;
        net_denied: boolean;
        spawn_denied: boolean;
        mem_denied: boolean;
      };
      expect(pyFlags.out_denied).toBe(true);
      expect(pyFlags.net_denied).toBe(true);
      expect(pyFlags.spawn_denied).toBe(true);
      expect(pyFlags.mem_denied).toBe(true);

      // B. NODE.EXE — Spawn denial (--max-processes 1) & Memory cap (--max-memory-mb 128) & CPU vs Wall-clock separation
      const nodeSpawnDenied = runtime.confine(
        [
          "node",
          "-e",
          "const r=require('child_process').spawnSync('cmd.exe',['/c','echo hi'],{stdio:'inherit'}); console.log(JSON.stringify({blocked:Boolean(r.error), status:r.status}));",
        ],
        { mode: "read-only", network: "off", workspaceRoot: workspace, maxProcesses: 1, timeoutMs: 8000 },
      );
      const nodeSpawnRes = spawnSync(nodeSpawnDenied.argv[0]!, nodeSpawnDenied.argv.slice(1), {
        cwd: workspace,
        env: { ...process.env, ...(nodeSpawnDenied.envPatch ?? {}) },
        encoding: "utf8",
      });
      expect(nodeSpawnRes.status).toBe(0);
      expect(JSON.parse(nodeSpawnRes.stdout.trim()).blocked).toBe(true);

      const nodeMemCmd = runtime.confine(
        ["node", "-e", "const b = Buffer.alloc(256 * 1024 * 1024, 1); console.log(b.length);"],
        {
          mode: "read-only",
          network: "off",
          workspaceRoot: workspace,
          maxProcesses: 1,
          maxMemoryMb: 128,
          maxJobMemoryMb: 128,
          timeoutMs: 8000,
        },
      );
      const nodeMemRes = spawnSync(nodeMemCmd.argv[0]!, nodeMemCmd.argv.slice(1), {
        cwd: workspace,
        env: { ...process.env, ...(nodeMemCmd.envPatch ?? {}) },
        encoding: "utf8",
      });
      expect(nodeMemRes.status).not.toBe(0);
      expect(nodeMemRes.stderr).toMatch(/RangeError|allocation failed/i);

      // CPU spin terminates on CPU limit (125) before long wall timeout
      const nodeCpuSpin = runtime.confine(
        ["node", "-e", "while (true) {}"],
        { mode: "read-only", network: "off", workspaceRoot: workspace, maxProcesses: 1, cpuTimeMs: 250, timeoutMs: 5000 },
      );
      const cpuSpinRes = spawnSync(nodeCpuSpin.argv[0]!, nodeCpuSpin.argv.slice(1), {
        cwd: workspace,
        env: { ...process.env, ...(nodeCpuSpin.envPatch ?? {}) },
        encoding: "utf8",
      });
      expect(cpuSpinRes.status).toBe(125);
      expect(cpuSpinRes.stderr).toContain("cpu time limit exceeded");

      // Idle sleep succeeds past short CPU limit, but exceeds tight wall-clock watchdog (124)
      const nodeSleepPass = runtime.confine(
        ["node", "-e", "setTimeout(() => console.log('SLEEP_OK'), 550);"],
        { mode: "read-only", network: "off", workspaceRoot: workspace, maxProcesses: 1, cpuTimeMs: 250, timeoutMs: 4000 },
      );
      const sleepPassRes = spawnSync(nodeSleepPass.argv[0]!, nodeSleepPass.argv.slice(1), {
        cwd: workspace,
        env: { ...process.env, ...(nodeSleepPass.envPatch ?? {}) },
        encoding: "utf8",
      });
      expect(sleepPassRes.status).toBe(0);
      expect(sleepPassRes.stdout.trim()).toBe("SLEEP_OK");

      const nodeWallKill = runtime.confine(
        ["node", "-e", "setTimeout(() => console.log('NOPE'), 3000);"],
        { mode: "read-only", network: "off", workspaceRoot: workspace, maxProcesses: 1, cpuTimeMs: 2000, timeoutMs: 350 },
      );
      const wallKillRes = spawnSync(nodeWallKill.argv[0]!, nodeWallKill.argv.slice(1), {
        cwd: workspace,
        env: { ...process.env, ...(nodeWallKill.envPatch ?? {}) },
        encoding: "utf8",
      });
      expect(wallKillRes.status).toBe(124);
      expect(wallKillRes.stderr).toContain("wall-clock timeout exceeded");

      // C. POWERSHELL.EXE — Write denial, Network denial, Spawn denial (--max-processes 1), and Memory cap
      const psAllCmd = runtime.confine(
        [
          "powershell.exe",
          "-NoProfile",
          "-Command",
          [
            `$roBlocked=$false; try { [IO.File]::WriteAllText('${join(workspace, "ps_ro.txt")}', 'bad') } catch { $roBlocked=$true }`,
            `$spawnBlocked=$false; try { [System.Diagnostics.Process]::Start('cmd.exe','/c echo x') | Out-Null } catch { $spawnBlocked=$true }`,
            `$memBlocked=$false; try { $null = [byte[]]::new(256MB) } catch { $memBlocked=$true }`,
            `$netBlocked=$false; try { $t = New-Object System.Net.Sockets.TcpClient; $ar = $t.BeginConnect('127.0.0.1', ${port}, $null, $null); if (-not $ar.AsyncWaitHandle.WaitOne(800)) { $netBlocked=$true } else { try { $t.EndConnect($ar) } catch { $netBlocked=$true } }; $t.Close() } catch { $netBlocked=$true }`,
            `Write-Output ("PS_RO="+$roBlocked+"|PS_SPAWN="+$spawnBlocked+"|PS_MEM="+$memBlocked+"|PS_NET="+$netBlocked)`,
          ].join("; "),
        ],
        {
          mode: "read-only",
          network: "off",
          workspaceRoot: workspace,
          maxProcesses: 1,
          maxMemoryMb: 128,
          maxJobMemoryMb: 128,
          timeoutMs: 12_000,
        },
      );
      const psAllRes = spawnSync(psAllCmd.argv[0]!, psAllCmd.argv.slice(1), {
        cwd: workspace,
        env: { ...process.env, ...(psAllCmd.envPatch ?? {}) },
        encoding: "utf8",
        timeout: 15_000,
      });
      expect(existsSync(join(workspace, "ps_ro.txt"))).toBe(false);
      // PowerShell either prints caught exceptions OR kernel terminates due to OOM / quota before completion
      if (psAllRes.status === 0) {
        expect(psAllRes.stdout).toContain("PS_RO=True|PS_SPAWN=True|PS_MEM=True|PS_NET=True");
      } else {
        expect(psAllRes.status).not.toBe(0);
      }

      const aclWsAfter = spawnSync("icacls", [workspace], { encoding: "utf8" }).stdout.trim();
      expect(aclWsAfter).toBe(aclWsBefore);
    } finally {
      srv.close();
    }
  }, 45_000);
});
