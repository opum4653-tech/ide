/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

export interface ContainerExecResult {
  stdout: string;
  stderr: string;
  exitCode: number | null;
   
  containerId?: string;
   
  durationMs: number;
}

export interface ContainerConfig {
   
  image: string;
   
  workDir?: string;
   
  mounts?: Array<{ host: string; container: string; readOnly?: boolean }>;
   
  env?: Record<string, string>;
   
  memoryLimit?: number;
   
  cpuLimit?: number;
   
  network?: "none" | "bridge" | "host";
   
  autoRemove?: boolean;
}

export const DEFAULT_CONTAINER_CONFIG: ContainerConfig = {
  image: "node:20-slim",
  workDir: "/workspace",
  network: "none",
  autoRemove: true,
  memoryLimit: 128 * 1024 * 1024,
};

export interface ShellRunner {
   
  run(command: string, opts?: { cwd?: string; timeout?: number }): Promise<{
    stdout: string;
    stderr: string;
    exitCode: number | null;
  }>;
}

export function buildDockerRunCommand(
  config: ContainerConfig,
  command: string,
): string {
  const args: string[] = ["docker", "run", "--rm"];

  if (config.workDir) args.push("-w", config.workDir);

  args.push("--network", config.network ?? "none");

  if (config.memoryLimit && config.memoryLimit > 0) {
    args.push("--memory", formatBytes(config.memoryLimit));
  }

  if (config.cpuLimit && config.cpuLimit > 0) {
    args.push("--cpus", String(config.cpuLimit));
  }

  if (config.autoRemove) args.push("--rm");

  for (const m of config.mounts ?? []) {
    const vol = m.readOnly ? `${m.host}:${m.container}:ro` : `${m.host}:${m.container}`;
    args.push("-v", vol);
  }

  for (const [k, v] of Object.entries(config.env ?? {})) {
    args.push("-e", `${k}=${v}`);
  }

  args.push(config.image);

  args.push("sh", "-c", quoteShell(command));

  return args.join(" ");
}

export function formatBytes(bytes: number): string {
  if (bytes >= 1024 * 1024 * 1024) return `${Math.floor(bytes / (1024 * 1024 * 1024))}g`;
  if (bytes >= 1024 * 1024) return `${Math.floor(bytes / (1024 * 1024))}m`;
  if (bytes >= 1024) return `${Math.floor(bytes / 1024)}k`;
  return String(bytes);
}

function quoteShell(s: string): string {
  return `'${s.replace(/'/g, "'\\''")}'`;
}

export async function isDockerAvailable(runner: ShellRunner): Promise<boolean> {
  try {
    const res = await runner.run("docker --version");
    return res.exitCode === 0 && /docker version/i.test(res.stdout);
  } catch {
    return false;
  }
}

export interface ContainerExecutor {
  readonly id: string;
   
  isAvailable(): Promise<boolean>;
   
  exec(command: string, config?: Partial<ContainerConfig>): Promise<ContainerExecResult>;
}

export class DockerExecutor implements ContainerExecutor {
  readonly id = "docker";
  constructor(
    private readonly runner: ShellRunner,
    private readonly defaultConfig: ContainerConfig = DEFAULT_CONTAINER_CONFIG,
  ) {}

  async isAvailable(): Promise<boolean> {
    return isDockerAvailable(this.runner);
  }

  async exec(command: string, config?: Partial<ContainerConfig>): Promise<ContainerExecResult> {
    const merged: ContainerConfig = { ...this.defaultConfig, ...config };
    const dockerCmd = buildDockerRunCommand(merged, command);
    const start = Date.now();
    const res = await this.runner.run(dockerCmd, { timeout: 30_000 });
    return {
      stdout: res.stdout,
      stderr: res.stderr,
      exitCode: res.exitCode,
      durationMs: Date.now() - start,
    };
  }
}

let activeExecutor: ContainerExecutor | null = null;

export function setContainerExecutor(ex: ContainerExecutor): void {
  activeExecutor = ex;
}

export function getContainerExecutor(): ContainerExecutor | null {
  return activeExecutor;
}

export function resetContainerExecutor(): void {
  activeExecutor = null;
}

export async function execInContainer(
  command: string,
  fallback: ShellRunner,
  config?: Partial<ContainerConfig>,
): Promise<ContainerExecResult & { containerized: boolean }> {
  const executor = activeExecutor;
  if (executor && (await executor.isAvailable())) {
    const res = await executor.exec(command, config);
    return { ...res, containerized: true };
  }
   
  const start = Date.now();
  const res = await fallback.run(command);
  return {
    stdout: res.stdout,
    stderr: res.stderr,
    exitCode: res.exitCode,
    durationMs: Date.now() - start,
    containerized: false,
  };
}
