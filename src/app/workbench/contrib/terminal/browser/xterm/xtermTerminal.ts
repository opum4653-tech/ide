/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Adapted from VS Code's src/vs/workbench/contrib/terminal/browser/xterm/xtermTerminal.ts at
 *  3c3f56db86a4034c108ae3642c8a58173d31b1ae.
 *  Licensed under the MIT License. See LICENSE.txt in the repo root / src/app/base/LICENSE.txt.
 *--------------------------------------------------------------------------------------------*/

import { FitAddon } from "@xterm/addon-fit";
import { SearchAddon, type ISearchOptions } from "@xterm/addon-search";
import { SerializeAddon } from "@xterm/addon-serialize";
import { Unicode11Addon } from "@xterm/addon-unicode11";
import { WebLinksAddon } from "@xterm/addon-web-links";
import { Terminal as RawXtermTerminal, type ITerminalInitOnlyOptions, type ITerminalOptions } from "@xterm/xterm";
import "../media/xterm.css";
import "../media/widgets.css";
import "../media/terminal.css";
import { Emitter } from "../../../../../base/common/event.js";
import { Disposable, toDisposable } from "../../../../../base/common/lifecycle.js";
import type { ITerminalCapabilityStore } from "../../../../../platform/workspace/terminal/common/capabilities/capabilities.js";
import type { ShellIntegrationStatus } from "../../../../../platform/workspace/terminal/common/terminal.js";
import { ShellIntegrationAddon } from "../../../../../platform/workspace/terminal/common/xterm/shellIntegrationAddon.js";
import { resolveVSCodeTerminalTheme } from "../../common/terminalColorRegistry.js";
import type { IXtermTerminal } from "../terminal.js";

const ANSI_STRIP_RE = /\x1B(?:[@-Z\\-_]|\[[0-?]*[ -/]*[@-~]|\][^\x07]*(?:\x07|\x1B\\))/g;

export interface IXtermTerminalCreateOptions {
  cols: number;
  rows: number;
  capabilities: ITerminalCapabilityStore;
  scrollback?: number;
  fontFamily?: string;
  fontSize?: number;
  lineHeight?: number;
  onData?: (data: string) => void;
  onResize?: (dims: { cols: number; rows: number }) => void;
  onTitleChange?: (title: string) => void;
}

export class XtermTerminal extends Disposable implements IXtermTerminal {
  readonly raw: RawXtermTerminal;
  private readonly _fitAddon: FitAddon;
  private readonly _searchAddon: SearchAddon;
  private readonly _serializeAddon: SerializeAddon;
  private readonly _shellIntegrationAddon: ShellIntegrationAddon;
  private _wrapperElement?: HTMLElement;
  private _hostElement?: HTMLElement;
  private _opened = false;

  private readonly _onDidFocus = this._register(new Emitter<void>());
  readonly onDidFocus = this._onDidFocus.event;

  private readonly _onDidBlur = this._register(new Emitter<void>());
  readonly onDidBlur = this._onDidBlur.event;

  readonly onDidChangeShellIntegrationStatus;

  constructor(options: IXtermTerminalCreateOptions) {
    super();

    const terminalOptions: ITerminalOptions & ITerminalInitOnlyOptions = {
      allowProposedApi: true,
      cols: options.cols,
      rows: options.rows,
      convertEol: false,
      cursorBlink: true,
      cursorStyle: "block",
      drawBoldTextInBrightColors: true,
      fontFamily: options.fontFamily || 'Consolas, "Courier New", monospace',
      fontSize: options.fontSize ?? 13,
      lineHeight: options.lineHeight ?? 1.2,
      minimumContrastRatio: 4.5,
      scrollback: options.scrollback ?? 5000,
      tabStopWidth: 8,
      theme: resolveVSCodeTerminalTheme(),
    };

    this.raw = this._register(new RawXtermTerminal(terminalOptions));
    this._fitAddon = new FitAddon();
    this._searchAddon = new SearchAddon();
    this._serializeAddon = new SerializeAddon();
    const unicode11Addon = new Unicode11Addon();
    const webLinksAddon = new WebLinksAddon((_event, uri) => {
      const api = (window as unknown as { api?: { invoke: (c: string, p?: unknown) => Promise<unknown> } }).api;
      if (api?.invoke) {
        void api.invoke("shell:open-external", { url: uri }).catch(() => {
          window.open(uri, "_blank", "noopener,noreferrer");
        });
      } else {
        window.open(uri, "_blank", "noopener,noreferrer");
      }
    });
    this._shellIntegrationAddon = this._register(new ShellIntegrationAddon(options.capabilities));
    this.onDidChangeShellIntegrationStatus = this._shellIntegrationAddon.onDidChangeStatus;

    this.raw.loadAddon(this._fitAddon);
    this.raw.loadAddon(this._searchAddon);
    this.raw.loadAddon(this._serializeAddon);
    this.raw.loadAddon(unicode11Addon);
    this.raw.unicode.activeVersion = "11";
    this.raw.loadAddon(webLinksAddon);
    this.raw.loadAddon(this._shellIntegrationAddon);

    if (options.onData) {
      this._register(this.raw.onData(options.onData));
    }
    if (options.onResize) {
      this._register(this.raw.onResize(options.onResize));
    }
    if (options.onTitleChange) {
      this._register(this.raw.onTitleChange(options.onTitleChange));
    }

    // Track focus / blur on xterm helper textarea identically to VS Code
    if (typeof MutationObserver !== "undefined" && typeof document !== "undefined") {
      const themeObserver = new MutationObserver(() => this.refreshThemeAndFonts());
      themeObserver.observe(document.documentElement, {
        attributes: true,
        attributeFilter: ["data-theme", "data-theme-name", "class"],
      });
      if (document.body) {
        themeObserver.observe(document.body, {
          attributes: true,
          attributeFilter: ["data-theme", "data-vscode-theme-name", "class"],
        });
      }
      this._register(toDisposable(() => themeObserver.disconnect()));
    }
  }

  get shellIntegrationStatus(): ShellIntegrationStatus {
    return this._shellIntegrationAddon.status;
  }

  attachToElement(container: HTMLElement): void {
    if (!this._wrapperElement) {
      this._wrapperElement = document.createElement("div");
      this._wrapperElement.className = "terminal-wrapper";
      this._hostElement = document.createElement("div");
      this._hostElement.className = "terminal-xterm-host";
      this._wrapperElement.appendChild(this._hostElement);
    }

    if (this._wrapperElement.parentElement !== container) {
      container.replaceChildren(this._wrapperElement);
    }

    if (!this._opened && this._hostElement) {
      this._opened = true;
      this.raw.open(this._hostElement);
      const textarea = this.raw.textarea;
      if (textarea) {
        const onFocus = () => this._onDidFocus.fire();
        const onBlur = () => this._onDidBlur.fire();
        textarea.addEventListener("focus", onFocus);
        textarea.addEventListener("blur", onBlur);
        this._register(
          toDisposable(() => {
            textarea.removeEventListener("focus", onFocus);
            textarea.removeEventListener("blur", onBlur);
          }),
        );
      }
      this.refreshThemeAndFonts();
      this._fitSafe();
    } else {
      this._fitSafe();
    }
  }

  private _fitSafe(): void {
    if (!this._opened) return;
    try {
      this._fitAddon.fit();
    } catch {
      // Container may not be laid out yet (width/height === 0)
    }
  }

  focus(): void {
    this.raw.focus();
  }

  clearBuffer(): void {
    this.raw.clear();
  }

  write(data: string): void {
    this.raw.write(data);
  }

  async paste(): Promise<void> {
    try {
      const text = await navigator.clipboard.readText();
      if (text) {
        this.raw.paste(text);
      }
    } catch {
      // Clipboard read denied or unavailable
    }
  }

  findNext(term: string, options?: ISearchOptions): boolean {
    if (!term) {
      this.clearSearchDecorations();
      return false;
    }
    return this._searchAddon.findNext(term, options);
  }

  findPrevious(term: string, options?: ISearchOptions): boolean {
    if (!term) {
      this.clearSearchDecorations();
      return false;
    }
    return this._searchAddon.findPrevious(term, options);
  }

  clearSearchDecorations(): void {
    this._searchAddon.clearDecorations();
  }

  refreshThemeAndFonts(): void {
    this.raw.options.theme = resolveVSCodeTerminalTheme();
  }

  forceRedraw(): void {
    if (!this._opened) return;
    this.raw.refresh(0, this.raw.rows - 1);
  }

  layout(width: number, height: number): { cols: number; rows: number } | undefined {
    if (!this._opened || width <= 0 || height <= 0) {
      return undefined;
    }
    this._fitSafe();
    return { cols: this.raw.cols, rows: this.raw.rows };
  }

  getSelection(): string {
    return this.raw.getSelection();
  }

  getBufferText(maxLines = 400): string {
    const raw = this._serializeAddon.serialize({ scrollback: maxLines });
    return raw.replace(ANSI_STRIP_RE, "").trim();
  }
}
