/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useState } from "react";
import { ChevronDown } from "lucide-react";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
  Button,
} from "@app/ui-primitives";
import { LanguagePicker } from "@app/ui-locale/client";
import { ThemePicker } from "@app/ui-theme/client";
import { localize } from "@app/nls";
import type { AppShellRuntime } from "../app/types";
import { StartupBrandHeader } from "./StartupBrandHeader";
import styles from "./startupOnboarding.module.css";
import type { StartupOnboardingStage } from "./StartupOnboarding";

export interface StartupSetupProps {
  runtime: Pick<AppShellRuntime, "init" | "initError">;
  transcript: string;
  importing: boolean;
  onStageChange(stage: StartupOnboardingStage): void;
  onTranscriptChange(transcript: string): void;
  onOpenAgentSettings(): void;
  onImportConversation(): void;
  onComplete(): void;
}

export function StartupSetup({
  runtime,
  transcript,
  importing,
  onStageChange,
  onTranscriptChange,
  onOpenAgentSettings,
  onImportConversation,
  onComplete,
}: StartupSetupProps) {
  const sdkStatus = runtime.initError
    ? localize("startup.onboarding.sdkUnavailable", "Unavailable")
    : runtime.init
      ? localize("startup.onboarding.sdkReady", "Ready")
      : localize("startup.onboarding.sdkStarting", "Starting");
  const sdkStatusKind = runtime.initError ? "error" : runtime.init ? "ready" : "starting";
  const [conversationOpen, setConversationOpen] = useState(() => Boolean(transcript.trim()));

  return (
    <main className={`startup-welcome ${styles.setup}`} data-testid="startup-onboarding-setup">
      <div className={`startup-welcome__inner ${styles.setupInner}`}>
        <div className={`wb-spring-in ${styles.setupStageBody}`}>
        <div className={`startup-welcome__grid ${styles.setupGrid}`}>
          <section className={`settings-section startup-welcome__col ${styles.policySection}`} data-testid="startup-setup-policies">
            <StartupBrandHeader />
            <h2 className="settings-section__title">
              {localize("startup.onboarding.policyHeading", "Workspace & Security Policy")}
            </h2>
            <div className={styles.policyBody}>
              <div className={styles.policyBlock}>
                <h3 className="settings-group-heading">
                  {localize("startup.onboarding.policyPrivacyHeading", "Local Data & Boundaries")}
                </h3>
                <p className={styles.policyParagraph}>
                  <strong>{localize("startup.onboarding.policyLocalTitle", "Local-First Storage")}:</strong>{" "}
                  {localize(
                    "startup.onboarding.policyLocalDescription",
                    "Workspaces, indexes, and session history stay in your local app directory unless you invoke a configured remote model.",
                  )}
                </p>
                <p className={styles.policyParagraph}>
                  <strong>{localize("startup.onboarding.policySandboxTitle", "Workspace & Sandbox Isolation")}:</strong>{" "}
                  {localize(
                    "startup.onboarding.policySandboxDescription",
                    "Agent tools enforce root-path confinement, sensitive-file shielding (.env, keys), and OS-level process/network controls where supported.",
                  )}
                </p>
              </div>

              <div className={styles.policyBlock}>
                <h3 className="settings-group-heading">
                  {localize("startup.onboarding.policyGovernanceHeading", "Permissions & Governance")}
                </h3>
                <p className={styles.policyParagraph}>
                  <strong>{localize("startup.onboarding.policyPermissionTitle", "Permission Modes & Rules")}:</strong>{" "}
                  {localize(
                    "startup.onboarding.policyPermissionDescription",
                    "File edits, shell execution, model allowlists, and feature policies remain governed by Settings → Policy.",
                  )}
                </p>
                <p className={styles.policyParagraph}>
                  <strong>{localize("startup.onboarding.policyLicenseTitle", "Open License & Memory Guarantee")}:</strong>{" "}
                  {localize(
                    "startup.onboarding.policyLicenseDescription",
                    "MIT-licensed runtime. Optional imported transcripts remain strictly in memory until you pick a workspace folder.",
                  )}
                </p>
              </div>
            </div>
          </section>

          <div className={`startup-welcome__col ${styles.setupControlsCol}`} data-testid="startup-setup-controls">
          <section className="settings-section startup-welcome__col">
            <h2 className="settings-section__title">
              {localize("startup.onboarding.preferencesHeading", "Preferences")}
            </h2>
            <div className="settings-group">
              <div className="settings-group__row">
                <div className="settings-group__info">
                  <div className="settings-group__title">
                    {localize("startup.onboarding.language", "Language")}
                  </div>
                  <div className="settings-group__desc">
                    {localize(
                      "startup.onboarding.languageDescription",
                      "Choose the language used by the interface.",
                    )}
                  </div>
                </div>
                <div className="settings-group__control">
                  <LanguagePicker />
                </div>
              </div>
              <div className="settings-group__row">
                <div className="settings-group__info">
                  <div className="settings-group__title">
                    {localize("startup.onboarding.appearance", "Appearance")}
                  </div>
                  <div className="settings-group__desc">
                    {localize(
                      "startup.onboarding.appearanceDescription",
                      "Choose dark, light, or system appearance.",
                    )}
                  </div>
                </div>
                <div className="settings-group__control">
                  <ThemePicker
                    compact={false}
                    label={localize("startup.onboarding.appearance", "Appearance")}
                  />
                </div>
              </div>
            </div>
          </section>

          <section className="settings-section startup-welcome__col">
            <h3 className="settings-group-heading">
              {localize("startup.onboarding.agentSettingsHeading", "Agent settings")}
            </h3>
            <div className="settings-group">
              <div className="settings-group__row">
                <div className="settings-group__info">
                  <div className="settings-group__title">
                    {localize("startup.onboarding.agentSettings", "Agent configuration")}
                  </div>
                  <div className="settings-group__desc">
                    {localize(
                      "startup.onboarding.agentSettingsDescription",
                      "Use the existing agent settings to configure behavior and tools.",
                    )}
                  </div>
                </div>
                <div className="settings-group__control">
                  <Button size="sm" variant="secondary" onClick={onOpenAgentSettings}>
                    {localize("startup.onboarding.openAgentSettings", "Open Agent Settings")}
                  </Button>
                </div>
              </div>
            </div>

            <h3 className="settings-group-heading">
              {localize("startup.onboarding.sdkHeading", "Official Agent SDK")}
            </h3>
            <div className="settings-group">
              <div className="settings-group__row">
                <div className="settings-group__info">
                  <div className="settings-group__title">
                    {localize("startup.onboarding.sdkStatus", "Runtime status")}
                  </div>
                  <div className="settings-group__desc">
                    {runtime.initError
                      ? localize(
                          "startup.onboarding.sdkErrorDescription",
                          "The agent runtime did not initialize. Review Agent Settings or restart the app.",
                        )
                      : localize(
                          "startup.onboarding.sdkDescription",
                          "The SDK is required by the app and is managed by its runtime lifecycle.",
                        )}
                  </div>
                </div>
                <div className="settings-group__control">
                  <span
                    className={styles.status}
                    data-status={sdkStatusKind}
                    data-testid="startup-sdk-status"
                    role="status"
                    aria-live="polite"
                  >
                    <span className={styles.statusDot} aria-hidden="true" />
                    {sdkStatus}
                  </span>
                </div>
              </div>
            </div>
          </section>

          <section className={`settings-section ${styles.conversationSection}`}>
          <h3 className="settings-group-heading">
            {localize(
              "startup.onboarding.conversationImportHeading",
              "Continue from a conversation",
            )}
          </h3>
          <div className="settings-group">
            <Accordion
              type="single"
              collapsible
              value={conversationOpen ? "transcript" : ""}
              onValueChange={(value) => setConversationOpen(value === "transcript")}
            >
              <AccordionItem value="transcript">
                <div className={`settings-group__row ${styles.importToggleRow}`}>
                  <div className="settings-group__info">
                    <div className="settings-group__title">
                      {localize("startup.onboarding.conversationPasteTitle", "Paste conversation text")}
                    </div>
                    <div className={`settings-group__desc ${styles.transcriptDescription}`}>
                      {localize(
                        "startup.onboarding.conversationOptionalDescription",
                        "Optional. Paste a transcript to start a new session with earlier context.",
                      )}
                    </div>
                  </div>
                  <div className="settings-group__control">
                    <AccordionTrigger asChild>
                      <Button
                        size="sm"
                        variant="secondary"
                        trailingIcon={
                          <ChevronDown
                            size={14}
                            className={conversationOpen ? styles.chevronOpen : undefined}
                            aria-hidden="true"
                          />
                        }
                      >
                        {conversationOpen
                          ? localize("startup.onboarding.hideConversationImport", "Hide")
                          : transcript.trim()
                            ? localize("startup.onboarding.editConversation", "Edit transcript")
                            : localize("startup.onboarding.addConversation", "Add transcript")}
                      </Button>
                    </AccordionTrigger>
                  </div>
                </div>
                <AccordionContent id="startup-conversation-import" className={styles.conversationContent}>
                  <div className={`settings-group__row ${styles.transcriptRow}`}>
                    <div className="settings-group__info">
                      <label className="settings-group__title" htmlFor="startup-conversation-input">
                        {localize("startup.onboarding.conversationInputLabel", "Conversation text")}
                      </label>
                      <div
                        id="startup-conversation-description"
                        className={`settings-group__desc ${styles.transcriptDescription}`}
                      >
                        {localize(
                          "startup.onboarding.conversationImportBehavior",
                          "Import starts a new session with the transcript as one context message. Original turns are not reconstructed, and the pasted text is held in memory until you start.",
                        )}
                      </div>
                    </div>
                    <div className={`settings-group__control ${styles.transcriptControl}`}>
                      <textarea
                        id="startup-conversation-input"
                        className={`settings-input ${styles.transcriptInput}`}
                        aria-describedby="startup-conversation-description"
                        value={transcript}
                        onChange={(event) => onTranscriptChange(event.currentTarget.value)}
                        placeholder={localize(
                          "startup.onboarding.conversationPlaceholder",
                          "Paste a conversation transcript here",
                        )}
                        spellCheck={false}
                      />
                    </div>
                  </div>
                  <div className={`settings-group__row ${styles.importActionRow}`}>
                    <div className="settings-group__info">
                      <div className="settings-group__title">
                        {localize("startup.onboarding.importActionTitle", "Start from this context")}
                      </div>
                      <div className={`settings-group__desc ${styles.importActionDescription}`}>
                        {localize(
                          "startup.onboarding.importActionDescription",
                          "Choose a project folder to create a real Ninsor session from the reviewed transcript.",
                        )}
                      </div>
                    </div>
                    <div className="settings-group__control">
                      <Button
                        size="sm"
                        variant="secondary"
                        disabled={!transcript.trim() || importing}
                        onClick={onImportConversation}
                      >
                        {importing
                          ? localize("startup.onboarding.importing", "Opening project...")
                          : localize("startup.onboarding.importAction", "Choose Project and Start")}
                      </Button>
                    </div>
                  </div>
                </AccordionContent>
              </AccordionItem>
            </Accordion>
          </div>
        </section>

          <div className={`startup-welcome__actions ${styles.footerActions}`}>
            <Button variant="secondary" onClick={() => onStageChange("welcome")}>
              {localize("startup.onboarding.back", "Back")}
            </Button>
            <Button variant="primary" onClick={onComplete}>
              {localize("startup.onboarding.finish", "Continue to Home")}
            </Button>
          </div>
        </div>
        </div>
        </div>
      </div>
    </main>
  );
}
