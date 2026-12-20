/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { useState } from "react";
import { Button } from "@app/ui-primitives";
import { invoke } from "@app/platform/electron-api";
import { localize } from "@app/nls";
import { product } from "@app/product";
import { StartupBrandHeader } from "./StartupBrandHeader";
import styles from "./startupOnboarding.module.css";

export function StartupWelcome({ onContinue }: { onContinue(): void }) {
  const [openingAccountPage, setOpeningAccountPage] = useState<"login" | "signup" | null>(null);
  const [accountPageError, setAccountPageError] = useState<string | null>(null);

  const openAccountPage = async (page: "login" | "signup") => {
    setOpeningAccountPage(page);
    setAccountPageError(null);
    try {
      const url = new URL(`/${page}`, `https://${product.domain}`).toString();
      await invoke("shell:open-external", { url });
    } catch (error) {
      setAccountPageError(
        localize(
          "startup.onboarding.accountPageError",
          "Could not open the Ninsor account page: {0}",
          String(error).replace(/^Error:\s*/u, ""),
        ),
      );
    } finally {
      setOpeningAccountPage(null);
    }
  };

  return (
    <main className={`startup-welcome ${styles.welcome}`} data-testid="startup-onboarding-welcome">
      <div className={`startup-welcome__inner ${styles.welcomeInner}`}>
        <div
          className={`wb-spring-in ${styles.welcomeBody}`}
          data-testid="startup-welcome-actions-center"
        >
          <div className={styles.welcomeStack}>
            <StartupBrandHeader />

            <div className={`startup-welcome__actions ${styles.welcomeActions}`}>
            <Button
              size="md"
              variant="primary"
              loading={openingAccountPage === "login"}
              disabled={openingAccountPage !== null}
              onClick={() => void openAccountPage("login")}
            >
              {localize("startup.onboarding.signIn", "Sign In")}
            </Button>
            <Button
              size="md"
              variant="secondary"
              loading={openingAccountPage === "signup"}
              disabled={openingAccountPage !== null}
              onClick={() => void openAccountPage("signup")}
            >
              {localize("startup.onboarding.signUp", "Sign Up")}
            </Button>
            <Button
              size="md"
              variant="secondary"
              disabled={openingAccountPage !== null}
              onClick={onContinue}
            >
              {localize("startup.onboarding.continue", "Continue")}
            </Button>
            {accountPageError ? (
              <p role="alert" className={styles.accountPageError}>
                {accountPageError}
              </p>
            ) : null}
            </div>
          </div>
        </div>
      </div>
    </main>
  );
}
