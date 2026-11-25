 







import { useEffect, useState } from "react";
import { XCloseIcon, CheckIcon } from "@ninide/ui-primitives/icons";
import { piAuthStatus } from "@/lib/agent/pi-client";
import type { InitResult } from "@/lib/agent/pi-client";
import { APP_BRAND_NAME, APP_VERSION } from "@/lib/platform/app-version";
import { useT } from "@/lib/platform/i18n";
import logoUrl from "@/assets/ninide-logo.svg";
 
 
const PI_BUILD_PATH = "vendor/pi-build (submodule)";

interface AboutDialogProps {
  open: boolean;
  onClose: () => void;
  init?: InitResult | null;
}

export function AboutDialog({ open, onClose, init }: AboutDialogProps) {
  const [authReady, setAuthReady] = useState<boolean | null>(null);
  const [providers, setProviders] = useState<string[]>([]);

  const title = useT("about.title");
  const versionLabel = useT("about.version");

  useEffect(() => {
    if (!open) return;
    piAuthStatus()
      .then((s) => {
        setAuthReady(s.ready);
        setProviders(s.providers);
      })
      .catch(() => setAuthReady(false));
  }, [open]);

  if (!open) return null;

   
   
   
  return (
    <div
      className="about-dialog__overlay"
      role="presentation"
      onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}
    >
      <div
        className="about-dialog"
        role="dialog"
        aria-label={title}
      >
        <button className="about-dialog__close" onClick={onClose} aria-label={useT("common.close")}>
          <XCloseIcon size="md" />
        </button>
        <div className="about-dialog__header">
          <img
            src={logoUrl}
            alt={APP_BRAND_NAME}
            className="about-dialog__logo"
            width={48}
            height={48}
          />
          <div>
            <h2 className="about-dialog__title">{APP_BRAND_NAME}</h2>
            <p className="about-dialog__subtitle">
              Autonomous AI Development Environment
            </p>
          </div>
        </div>
        <dl className="about-dialog__list">
          <div className="about-dialog__row">
            <dt>{versionLabel}</dt>
            <dd>v{APP_VERSION}</dd>
          </div>
          <div className="about-dialog__row">
            <dt>pi agent</dt>
            <dd>{init?.agentVersion ?? "Unknown"}</dd>
          </div>
          <div className="about-dialog__row">
            <dt>Default Model</dt>
            <dd>{init?.defaultModelId ?? "Not specified"}</dd>
          </div>
          <div className="about-dialog__row">
            <dt>Working Directory</dt>
            <dd title={init?.cwd}>{init?.cwd ?? "—"}</dd>
          </div>
          <div className="about-dialog__row">
            <dt>Kernel Engine</dt>
            <dd title={PI_BUILD_PATH}>
              <code>{PI_BUILD_PATH}</code>
            </dd>
          </div>
          <div className="about-dialog__row">
            <dt>Auth Status</dt>
            <dd>
              {authReady === null ? (
                "..."
              ) : authReady ? (
                <span className="about-dialog__auth-ok">
                  <CheckIcon size="sm" />
                  Ready ({providers.join(", ") || "No providers"})
                </span>
              ) : (
                <span className="about-dialog__auth-warn">Not configured</span>
              )}
            </dd>
          </div>
          {providers.length > 0 && (
            <div className="about-dialog__row">
              <dt>Configured Providers</dt>
              <dd>{providers.join(", ")}</dd>
            </div>
          )}
        </dl>
        <p className="about-dialog__footer">
          Powered by <code>Electron</code> + <code>React</code> +{" "}
          <code>Pi agent runtime</code>.
        </p>
      </div>
    </div>
  );
}
