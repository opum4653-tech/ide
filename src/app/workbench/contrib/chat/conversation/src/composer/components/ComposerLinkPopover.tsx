/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import * as Popover from "@radix-ui/react-popover";
import { useEffect, useState } from "react";
import { Check, ExternalLink, Link2, Pencil, X } from "lucide-react";
import { invoke } from "@app/platform/electronApi";
import { parseSafeHttpUrl } from "../controller/linkUtils";

export interface ActiveComposerLink {
  href: string;
  text: string;
  from: number;
  to: number;
  rect: { left: number; top: number; width: number; height: number };
}

export interface ComposerLinkPopoverProps {
  link: ActiveComposerLink | null;
  onClose: () => void;
  onUpdateText: (link: ActiveComposerLink, nextText: string) => void;
  onUpdateHref: (link: ActiveComposerLink, nextHref: string) => void;
  onToast?: (msg: string) => void;
}

type PopoverMode = "actions" | "editText" | "editLink";

export function ComposerLinkPopover({
  link,
  onClose,
  onUpdateText,
  onUpdateHref,
  onToast,
}: ComposerLinkPopoverProps) {
  const [mode, setMode] = useState<PopoverMode>("actions");
  const [draftValue, setDraftValue] = useState("");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setMode("actions");
    setDraftValue("");
    setError(null);
  }, [link?.from, link?.to, link?.href]);

  if (!link) return null;

  const handleOpenLink = () => {
    const parsed = parseSafeHttpUrl(link.href);
    if (!parsed) {
      onToast?.("Blocked unsafe or invalid link URL.");
      onClose();
      return;
    }
    void invoke("shell:open-external", { url: parsed.href }).catch(() => {
      onToast?.("Unable to open link in external browser.");
    });
    onClose();
  };

  const handleSaveText = () => {
    const next = draftValue.trim();
    if (!next) {
      setError("Link text cannot be empty.");
      return;
    }
    onUpdateText(link, next);
    onClose();
  };

  const handleSaveHref = () => {
    const parsed = parseSafeHttpUrl(draftValue);
    if (!parsed) {
      setError("Enter a valid http:// or https:// URL.");
      return;
    }
    onUpdateHref(link, parsed.href);
    onClose();
  };

  return (
    <Popover.Root
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <Popover.Anchor asChild>
        <span
          aria-hidden="true"
          style={{
            position: "fixed",
            left: link.rect.left,
            top: link.rect.top,
            width: Math.max(1, link.rect.width),
            height: Math.max(1, link.rect.height),
            pointerEvents: "none",
          }}
        />
      </Popover.Anchor>
      <Popover.Portal>
        <Popover.Content
          side="top"
          align="start"
          sideOffset={6}
          collisionPadding={8}
          avoidCollisions
          className="wb-composer-link-popover"
          data-testid="composer-link-popover"
          onEscapeKeyDown={onClose}
          onOpenAutoFocus={(e) => {
            if (mode === "actions") e.preventDefault();
          }}
        >
          {mode === "actions" ? (
            <div className="wb-composer-link-popover__actions" role="toolbar" aria-label="Link actions">
              <button
                type="button"
                className="wb-composer-link-popover__btn"
                data-testid="composer-link-open"
                onClick={handleOpenLink}
              >
                <ExternalLink size={13} strokeWidth={1.75} aria-hidden="true" />
                <span>Open link</span>
              </button>
              <span className="wb-composer-link-popover__sep" aria-hidden="true" />
              <button
                type="button"
                className="wb-composer-link-popover__btn"
                data-testid="composer-link-edit-text"
                onClick={() => {
                  setDraftValue(link.text);
                  setError(null);
                  setMode("editText");
                }}
              >
                <Pencil size={13} strokeWidth={1.75} aria-hidden="true" />
                <span>Edit text</span>
              </button>
              <span className="wb-composer-link-popover__sep" aria-hidden="true" />
              <button
                type="button"
                className="wb-composer-link-popover__btn"
                data-testid="composer-link-edit-href"
                onClick={() => {
                  setDraftValue(link.href);
                  setError(null);
                  setMode("editLink");
                }}
              >
                <Link2 size={13} strokeWidth={1.75} aria-hidden="true" />
                <span>Edit link</span>
              </button>
            </div>
          ) : (
            <form
              className="wb-composer-link-popover__form"
              onSubmit={(e) => {
                e.preventDefault();
                if (mode === "editText") handleSaveText();
                else handleSaveHref();
              }}
            >
              <input
                type="text"
                autoFocus
                className="wb-composer-link-popover__input"
                value={draftValue}
                onChange={(e) => {
                  setDraftValue(e.target.value);
                  if (error) setError(null);
                }}
                onKeyDown={(e) => {
                  if (e.key === "Escape") {
                    e.preventDefault();
                    setMode("actions");
                    setError(null);
                  }
                }}
                placeholder={mode === "editText" ? "Display text" : "https://example.com"}
                aria-label={mode === "editText" ? "Link display text" : "Link URL"}
                data-testid={mode === "editText" ? "composer-link-text-input" : "composer-link-href-input"}
              />
              <button
                type="submit"
                className="wb-composer-link-popover__icon-btn"
                aria-label="Save"
                title="Save"
                data-testid="composer-link-save"
              >
                <Check size={14} strokeWidth={2} aria-hidden="true" />
              </button>
              <button
                type="button"
                className="wb-composer-link-popover__icon-btn"
                aria-label="Cancel"
                title="Cancel"
                onClick={() => {
                  setMode("actions");
                  setError(null);
                }}
              >
                <X size={14} strokeWidth={2} aria-hidden="true" />
              </button>
              {error && (
                <div className="wb-composer-link-popover__error" role="alert">
                  {error}
                </div>
              )}
            </form>
          )}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
