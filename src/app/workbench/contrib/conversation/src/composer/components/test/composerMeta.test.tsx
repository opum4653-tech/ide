// @vitest-environment jsdom
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

import { ComposerMetaRow } from "../ComposerMetaRow";

const HERE = dirname(dirname(fileURLToPath(import.meta.url)));
const ROOT = resolve(HERE, "../../../../../../../..");

describe("ComposerMetaRow, ExecutionTargetPicker & BranchPicker", () => {
  afterEach(() => {
    cleanup();
    delete (window as unknown as { api?: unknown }).api;
  });

  it("renders top meta bar before messages with Workspace, Branch, This Computer, and Execution Scope", async () => {
    const invokeSpy = vi.fn(async (channel: string, args?: unknown) => {
      if (channel === "git:status") return { isRepo: true, branch: "main", entries: [] };
      if (channel === "git:worktrees") {
        return { worktrees: [{ path: "/repo/dekora", head: "abc1234", branch: "main", isMain: true }] };
      }
      if (channel === "startup:list-ssh-hosts") return { hosts: [], configPath: "~/.ssh/config" };
      if (channel === "app:channel") {
        const req = args as { channel?: string; command?: string; arg?: { scope?: string } };
        if (req?.channel === "permission" && req?.command === "getScope") {
          return { scope: "full_access" };
        }
        if (req?.channel === "permission" && req?.command === "setScope") {
          return { scope: req.arg?.scope ?? "ask" };
        }
      }
      return null;
    });
    (window as unknown as { api?: { apiVersion: number; invoke: typeof invokeSpy } }).api = {
      apiVersion: 1,
      invoke: invokeSpy,
    };

    await act(async () => {
      render(
        <ComposerMetaRow
          placement="above"
          showWorkspacePicker={true}
          cwd="/repo/dekora"
          workspaces={[{ cwd: "/repo/dekora", title: "dekora" }] as never}
          onSelectWorkspace={vi.fn()}
        />,
      );
    });

    const bar = screen.getByTestId("composer-meta-top");
    expect(bar.className).not.toContain("wb-composer-meta--bottom");
    expect(screen.getByText("dekora")).toBeTruthy();
    expect(screen.getByText("main")).toBeTruthy();
    expect(screen.getByText("This Computer")).toBeTruthy();
    expect(screen.getByText("Full Access")).toBeTruthy();

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /Execution scope: Full Access/i }));
    });
    expect(screen.getByText("Execution Scope")).toBeTruthy();

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Ask" }));
    });
    expect(invokeSpy).toHaveBeenCalledWith("app:channel", {
      channel: "permission",
      command: "setScope",
      arg: { scope: "ask" },
    });
    expect(screen.getByText("Ask")).toBeTruthy();
  });

  it("renders bottom meta bar after messages without workspace picker and opens real Run on and Execution Scope options", async () => {
    const invokeSpy = vi.fn(async (channel: string, args?: unknown) => {
      if (channel === "git:status") return { isRepo: true, branch: "fix/layout", entries: [] };
      if (channel === "git:worktrees") {
        return { worktrees: [{ path: "/repo/dekora", head: "abc1234", branch: "fix/layout", isMain: true }] };
      }
      if (channel === "startup:list-ssh-hosts") {
        return { hosts: [{ alias: "prod-box", hostName: "10.0.0.5", user: "ubuntu", port: 22 }], configPath: "" };
      }
      if (channel === "app:channel") {
        const req = args as { channel?: string; command?: string };
        if (req?.channel === "permission" && req?.command === "getScope") {
          return { scope: "full_access" };
        }
      }
      if (channel === "git:worktree-add") {
        const input = args as { name?: string };
        return { path: `/repo/dekora/.app-worktrees/${input.name}`, branch: `agent/${input.name}` };
      }
      return null;
    });
    const onSelectWorkspace = vi.fn();
    (window as unknown as { api?: { apiVersion: number; invoke: typeof invokeSpy } }).api = {
      apiVersion: 1,
      invoke: invokeSpy,
    };

    await act(async () => {
      render(
        <ComposerMetaRow
          placement="below"
          showWorkspacePicker={true}
          cwd="/repo/dekora"
          workspaces={[{ cwd: "/repo/dekora", title: "dekora" }] as never}
          onSelectWorkspace={onSelectWorkspace}
        />,
      );
    });

    const bar = screen.getByTestId("composer-meta-bottom");
    expect(bar.className).toContain("wb-composer-meta--bottom");
    expect(screen.queryByText("dekora")).toBeNull();
    expect(screen.getByText("fix/layout")).toBeTruthy();
    expect(screen.getByText("This Computer")).toBeTruthy();
    expect(screen.getByText("Full Access")).toBeTruthy();

    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: /Run on This Computer/i }));
    expect(screen.getByText("Run on")).toBeTruthy();
    expect(screen.getByText("Remote Machine")).toBeTruthy();
    expect(screen.getByText("New Worktree")).toBeTruthy();

    await user.hover(screen.getByText("Remote Machine"));
    await user.click(screen.getByText("Remote Machine"));
    expect(await screen.findByText("prod-box")).toBeTruthy();
    expect(screen.getByText("Connect via SSH")).toBeTruthy();
  });

  it("keeps narrow inline composer buttons inside the box via CSS container rules", () => {
    const sidebarMenusCss = readFileSync(
      join(ROOT, "src/app/workbench/browser/styles/sidebarMenus.css"),
      "utf8",
    );
    expect(sidebarMenusCss).toContain("@container wb-composer (max-width: 480px)");
    expect(sidebarMenusCss).toContain(".wb-composer-meta--bottom");
  });
});
