 






import { useEffect, useRef, useState } from "react";
import { useLocale } from "@ninide/ui-locale/client";
import {
  CheckIcon,
  ChevronsUpDownIcon,
  ShieldCheckIcon,
  WarningOutlineIcon,
} from "@ninide/ui-primitives/icons";
import type { AutomationPermissionMode } from "@ninide/shared-types";

export function AutomationPermissionPicker({
  value,
  onChange,
  disabled = false,
}: {
  value: AutomationPermissionMode;
  onChange: (mode: AutomationPermissionMode) => void;
  disabled?: boolean;
}) {
  const locale = useLocale();
  const t = locale.t;
  const [isOpen, setIsOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!isOpen) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) setIsOpen(false);
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, [isOpen]);

  const isFullAccess = value === "fullAccess";
  const select = (mode: AutomationPermissionMode) => {
    onChange(mode);
    setIsOpen(false);
  };

  return (
    <div className="automation-permission-picker monaco-dropdown" ref={containerRef}>
      <button
        type="button"
        className={`automation-permission-picker__trigger ${isFullAccess ? "automation-permission-picker__trigger--warning" : "automation-permission-picker__trigger--safe"}`}
        disabled={disabled}
        aria-expanded={isOpen}
        onClick={() => setIsOpen((v) => !v)}
      >
        {isFullAccess ? <WarningOutlineIcon size="sm" /> : <ShieldCheckIcon size="sm" />}
        <span className="automation-permission-picker__label">
          {isFullAccess ? t("automation.permission.fullAccess") : t("automation.permission.default")}
        </span>
        <span className="automation-permission-picker__caret">
          <ChevronsUpDownIcon size="sm" />
        </span>
      </button>
      {isOpen && (
        <div
          className="automation-permission-picker__dropdown dropdown-menu"
          role="radiogroup"
          aria-label={t("automation.permission.mode")}
        >
          <button
            type="button"
            role="radio"
            aria-checked={isFullAccess}
            className={`automation-permission-picker__item${isFullAccess ? " automation-permission-picker__item--selected" : ""}`}
            onClick={() => select("fullAccess")}
          >
            <span className="automation-permission-picker__check-col">
              {isFullAccess && <CheckIcon size="md" />}
            </span>
            <span className="automation-permission-picker__icon-col">
              <WarningOutlineIcon size="md" />
            </span>
            <div className="automation-permission-picker__option">
              <span className="automation-permission-picker__option-title">
                {t("automation.permission.fullAccess")}
                <span className="automation-permission-picker__option-recommend">
                  {t("automation.permission.recommended")}
                </span>
              </span>
              <span className="automation-permission-picker__option-desc">
                {t("automation.permission.fullAccessDescription")}
              </span>
            </div>
          </button>
          <button
            type="button"
            role="radio"
            aria-checked={!isFullAccess}
            className={`automation-permission-picker__item automation-permission-picker__item--divider${!isFullAccess ? " automation-permission-picker__item--selected" : ""}`}
            onClick={() => select("default")}
          >
            <span className="automation-permission-picker__check-col">
              {!isFullAccess && <CheckIcon size="md" />}
            </span>
            <span className="automation-permission-picker__icon-col">
              <ShieldCheckIcon size="md" />
            </span>
            <div className="automation-permission-picker__option">
              <span className="automation-permission-picker__option-title">
                {t("automation.permission.default")}
              </span>
              <span className="automation-permission-picker__option-desc">
                {t("automation.permission.defaultDescription")}
              </span>
            </div>
          </button>
        </div>
      )}
    </div>
  );
}
