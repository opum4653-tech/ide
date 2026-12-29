/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { localize } from "@app/nls";
import { product } from "@app/product";
import logoMarkUrl from "@/assets/appLogo.svg";

/**
 * Shared top-left brand header used uniformly across Onboarding Welcome,
 * Onboarding Setup, and Home Startup screens.
 */
export function StartupBrandHeader({ centered = false }: { centered?: boolean } = {}) {
  return (
    <header
      className={"startup-welcome__hero" + (centered ? " startup-welcome__hero--centered" : "")}
      data-testid="startup-brand-header"
    >
      <img
        className="startup-welcome__logo"
        src={logoMarkUrl}
        alt=""
        aria-hidden="true"
        draggable={false}
      />
      <div>
        <h1 className="startup-welcome__title">
          {localize("startup.onboarding.welcomeTitle", "Welcome to {0}", product.nameShort)}
        </h1>
        <p className="startup-welcome__subtitle">
          {localize(
            "startup.onboarding.welcomeDescription",
            "A focused workspace for building with AI.",
          )}
        </p>
      </div>
    </header>
  );
}
