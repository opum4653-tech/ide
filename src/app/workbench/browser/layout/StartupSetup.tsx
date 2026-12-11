/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { Button } from "@app/ui-primitives";
import { LanguagePicker } from "@app/ui-locale/client";
import { ThemePicker } from "@app/ui-theme/client";
import { localize } from "@app/nls";
import { product } from "@app/product";
import logoMarkUrl from "@/assets/appLogo.svg";
import type { AppShellRuntime } from "../app/types";
import styles from "./startupOnboarding.module.css";
import type { StartupOnboardingStage } from "./StartupOnboarding";

export interface StartupSetupProps {
  runtime: AppShellRuntime;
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

  return (
    <main className="startup-welcome" data-testid="startup-onboarding-setup">
      <div className="startup-welcome__inner">
        <header className="startup-welcome__hero">
          <img
            className="startup-welcome__logo"
            src={logoMarkUrl}
            alt=""
            aria-hidden="true"
            draggable={false}
          />
          <div>
            <h2 className="settings-section__title">
              {localize("startup.onboarding.setupTitle", "Set up {0}", product.nameShort)}
            </h2>
            <p className="startup-welcome__subtitle">
              {localize(
                "startup.onboarding.setupDescription",
                "Choose your preferences and review the available agent services.",
              )}
            </p>
          </div>
        </header>

        <div className="startup-welcome__grid">
          <section className="settings-section startup-welcome__col">
            <h2 className="settings-section__title">
              {localize("startup.onboarding.preferencesHeading", "Preferences")}
            </h2>
            <h3 className="settings-group-heading">
              {localize("startup.onboarding.languageAppearanceHeading", "Language and appearance")}
            </h3>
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
            <h2 className="settings-section__title">
              {localize("startup.onboarding.agentHeading", "Agent")}
            </h2>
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
                <div className="settings-group__control settings-group__control--inline">
                  <span className={styles.status} data-testid="startup-sdk-status">
                    {sdkStatus}
                  </span>
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled
                    aria-label={localize(
                      "startup.onboarding.sdkManaged",
                      "SDK activation is managed by the app",
                    )}
                  >
                    {localize("startup.onboarding.sdkManagedLabel", "Managed by app")}
                  </Button>
                </div>
              </div>
            </div>
          </section>
        </div>

        <section className="settings-section">
          <h2 className="settings-section__title">
            {localize("startup.onboarding.conversationHeading", "Conversation history")}
          </h2>
          <h3 className="settings-group-heading">
            {localize(
              "startup.onboarding.conversationImportHeading",
              "Continue from a conversation",
            )}
          </h3>
          <div className="settings-group">
            <div className="settings-group__row">
              <div className="settings-group__info">
                <div className="settings-group__title">
                  {localize("startup.onboarding.conversationPasteTitle", "Paste conversation text")}
                </div>
                <div className="settings-group__desc">
                  {localize(
                    "startup.onboarding.conversationPasteDescription",
                    "Review the transcript below. Provider export files are not parsed; paste readable conversation text instead.",
                  )}
                </div>
              </div>
              <div className={`settings-group__control ${styles.transcriptControl}`}>
                <textarea
                  className={`settings-input ${styles.transcriptInput}`}
                  aria-label={localize(
                    "startup.onboarding.conversationInputLabel",
                    "Conversation text",
                  )}
                  value={transcript}
                  onChange={(event) => onTranscriptChange(event.currentTarget.value)}
                  placeholder={localize(
                    "startup.onboarding.conversationPlaceholder",
                    "Paste a conversation transcript here",
                  )}
                  spellCheck={false}
                />
                {transcript.trim() ? (
                  <>
                    <div className="settings-group__title">
                      {localize("startup.onboarding.conversationPreview", "Preview")}
                    </div>
                    <pre className={styles.transcriptPreview}>{transcript}</pre>
                  </>
                ) : null}
                <div className={styles.notice}>
                  {localize(
                    "startup.onboarding.conversationImportBehavior",
                    "Import starts a new session with the transcript as one context message. Original turns are not reconstructed, and the pasted text is held in memory until you start.",
                  )}
                </div>
              </div>
            </div>
            <div className="settings-group__row">
              <div className="settings-group__info">
                <div className="settings-group__title">
                  {localize("startup.onboarding.importActionTitle", "Start from this context")}
                </div>
                <div className="settings-group__desc">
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
          </div>
        </section>

        <div className="startup-welcome__actions">
          <Button variant="secondary" onClick={() => onStageChange("welcome")}>
            {localize("startup.onboarding.back", "Back")}
          </Button>
          <Button variant="primary" onClick={onComplete}>
            {localize("startup.onboarding.finish", "Continue to Home")}
          </Button>
        </div>
      </div>
    </main>
  );
}
