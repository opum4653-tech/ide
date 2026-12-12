// @vitest-environment jsdom
/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { invoke } from "@app/platform/electron-api";
import { TitleBar } from "@app/ui-shell";
import { StartupBrandHeader } from "../StartupBrandHeader";
import { StartupSetup } from "../StartupSetup";
import { StartupWelcome } from "../StartupWelcome";

vi.mock("@app/platform/electron-api", () => ({
  invoke: vi.fn(async () => undefined),
}));
vi.mock("@app/ui-locale/client", () => ({ LanguagePicker: () => null }));
vi.mock("@app/ui-theme/client", () => ({ ThemePicker: () => null }));

afterEach(cleanup);

describe("startup onboarding views", () => {
  it("opens the optional transcript editor when requested", () => {
    render(
      <StartupSetup
        runtime={{ init: null, initError: null }}
        transcript=""
        importing={false}
        onStageChange={vi.fn()}
        onTranscriptChange={vi.fn()}
        onOpenAgentSettings={vi.fn()}
        onImportConversation={vi.fn()}
        onComplete={vi.fn()}
      />,
    );

    expect(screen.queryByRole("button", { name: "Sign In" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Sign Up" })).toBeNull();
    const header = screen.getByTestId("startup-brand-header");
    expect(header.textContent).toContain("Welcome to Ninsor");
    expect(header.textContent).toContain("A focused workspace for building with AI.");
    expect(header.querySelector("img.startup-welcome__logo")).not.toBeNull();
    // No watermark image in bottom-right corner
    expect(document.querySelectorAll("main img")).toHaveLength(1);
    expect(document.querySelector(".wb-spring-in")).not.toBeNull();
    const policyCol = screen.getByTestId("startup-setup-policies");
    const controlsCol = screen.getByTestId("startup-setup-controls");
    expect(policyCol.textContent).toContain("Workspace & Security Policy");
    expect(policyCol.querySelector(".settings-group")).toBeNull();
    expect(controlsCol.textContent).toContain("Preferences");
    expect(controlsCol.textContent).not.toContain("LANGUAGE AND APPEARANCE");
    expect(controlsCol.querySelector("h2")?.textContent).toBe("Preferences");
    expect(screen.queryByRole("heading", { name: "Agent" })).toBeNull();
    expect(screen.queryByRole("heading", { name: "Conversation history" })).toBeNull();
    expect(controlsCol.textContent).toContain("Paste conversation text");
    const toggle = screen.getByRole("button", { name: "Add transcript" });
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryByRole("textbox")).toBeNull();

    fireEvent.click(toggle);

    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    expect(screen.getByRole("textbox", { name: "Conversation text" })).toBeTruthy();
  });

  it("opens website sign-in and sign-up and keeps Continue available", async () => {
    const onContinue = vi.fn();
    const { container } = render(
      <StartupWelcome onContinue={onContinue} />,
    );

    expect(container.querySelector(".settings-section, .settings-group")).toBeNull();
    expect(screen.queryByRole("heading", { name: "Choose how to continue" })).toBeNull();
    expect(container.querySelector("form")).toBeNull();

    const header = screen.getByTestId("startup-brand-header");
    expect(header.textContent).toContain("Welcome to Ninsor");
    expect(header.textContent).toContain("A focused workspace for building with AI.");
    expect(container.querySelectorAll("main img")).toHaveLength(1);
    const centeredBody = screen.getByTestId("startup-welcome-actions-center");
    expect(centeredBody.classList.contains("wb-spring-in")).toBe(true);
    const centeredHeader = centeredBody.querySelector('[data-testid="startup-brand-header"]');
    const actionsGroup = centeredBody.querySelector(".startup-welcome__actions");
    expect(centeredHeader).not.toBeNull();
    expect(actionsGroup).not.toBeNull();
    expect(
      centeredHeader!.compareDocumentPosition(actionsGroup!) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBe(Node.DOCUMENT_POSITION_FOLLOWING);

    fireEvent.click(screen.getByRole("button", { name: "Sign In" }));
    await waitFor(() =>
      expect(invoke).toHaveBeenCalledWith("shell:open-external", {
        url: "https://ninsor.com/login",
      }),
    );
    fireEvent.click(screen.getByRole("button", { name: "Sign Up" }));
    await waitFor(() =>
      expect(invoke).toHaveBeenCalledWith("shell:open-external", {
        url: "https://ninsor.com/signup",
      }),
    );

    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    expect(onContinue).toHaveBeenCalledOnce();
  });

  it("renders the unified brand header identically via StartupBrandHeader", () => {
    render(<StartupBrandHeader />);
    const header = screen.getByTestId("startup-brand-header");
    expect(screen.getByRole("heading", { name: "Welcome to Ninsor" })).toBeTruthy();
    expect(screen.getByText("A focused workspace for building with AI.")).toBeTruthy();
    expect(header.querySelector("img.startup-welcome__logo")).not.toBeNull();
  });

  it("renders minimal onboarding TitleBar with drag support and zero buttons or logo", () => {
    const { container } = render(<TitleBar minimal onPlaceholder={vi.fn()} />);
    const minimalBar = screen.getByTestId("titlebar-minimal");
    expect(minimalBar.classList.contains("titlebar--minimal")).toBe(true);
    expect(minimalBar.hasAttribute("data-app-drag")).toBe(true);
    expect(container.querySelector("button, img")).toBeNull();
  });
});
