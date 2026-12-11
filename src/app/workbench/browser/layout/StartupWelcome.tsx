/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useState } from "react";
import { Button } from "@app/ui-primitives";
import { localize } from "@app/nls";
import { product } from "@app/product";
import logoMarkUrl from "@/assets/appLogo.svg";
import styles from "./startupOnboarding.module.css";
import type { StartupOnboardingStage } from "./StartupOnboarding";

export function StartupWelcome({
  onStageChange,
}: {
  onStageChange(stage: StartupOnboardingStage): void;
}) {
  const [accountNotice, setAccountNotice] = useState("");
  const showAccountUnavailable = () =>
    setAccountNotice(
      localize(
        "startup.onboarding.accountUnavailable",
        "Account services are not configured in this build. No account data was sent.",
      ),
    );

  return (
    <main className="startup-welcome" data-testid="startup-onboarding-welcome">
      <div className="startup-welcome__inner">
        <section className="settings-section">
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
                {localize("startup.onboarding.welcomeTitle", "Welcome to {0}", product.nameShort)}
              </h2>
              <p className="startup-welcome__subtitle">
                {localize(
                  "startup.onboarding.welcomeDescription",
                  "Set up your workspace preferences before you begin.",
                )}
              </p>
            </div>
          </header>

          <h3 className="settings-group-heading">
            {localize("startup.onboarding.accountHeading", "Choose how to continue")}
          </h3>
          <div className="settings-group">
            <div className="settings-group__row">
              <div className="settings-group__info">
                <div className="settings-group__title">
                  {localize("startup.onboarding.accountTitle", "Account")}
                </div>
                <div className="settings-group__desc">
                  {localize(
                    "startup.onboarding.accountDescription",
                    "Account access is optional. You can continue without signing in.",
                  )}
                </div>
              </div>
              <div className="settings-group__control">
                <div className="startup-welcome__actions">
                  <Button variant="secondary" onClick={showAccountUnavailable}>
                    {localize("startup.onboarding.signIn", "Sign In")}
                  </Button>
                  <Button variant="secondary" onClick={showAccountUnavailable}>
                    {localize("startup.onboarding.signUp", "Sign Up")}
                  </Button>
                  <Button variant="primary" onClick={() => onStageChange("setup")}>
                    {localize("startup.onboarding.continueGuest", "Continue as Guest")}
                  </Button>
                </div>
              </div>
            </div>
            {accountNotice ? (
              <p className={styles.notice} role="status" aria-live="polite">
                {accountNotice}
              </p>
            ) : null}
          </div>
        </section>
      </div>
    </main>
  );
}
