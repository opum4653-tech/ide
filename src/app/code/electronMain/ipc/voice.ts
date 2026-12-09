/*---------------------------------------------------------------------------------------------
 *  Copyright (c) App Contributors. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import type { BrowserWindow } from "electron";
import { wrapIpcHandler } from "./wrap";

let activeVoiceProc: ChildProcessWithoutNullStreams | null = null;

function stopActiveVoiceProcess(): void {
  if (!activeVoiceProc) return;
  try {
    activeVoiceProc.stdin.write("STOP\n");
  } catch {
    // ignore
  }
  try {
    activeVoiceProc.kill();
  } catch {
    // ignore
  }
  activeVoiceProc = null;
}

const WIN_SPEECH_PS_SCRIPT = `
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
Add-Type -AssemblyName System.Speech
Add-Type -ReferencedAssemblies 'System.Speech' -TypeDefinition @"
using System;
using System.Globalization;
using System.Speech.Recognition;

public static class WinSpeechHost {
  public static void Run(string cultureName) {
    SpeechRecognitionEngine rec = null;
    if (!string.IsNullOrWhiteSpace(cultureName)) {
      try { rec = new SpeechRecognitionEngine(CultureInfo.GetCultureInfo(cultureName)); } catch { rec = null; }
    }
    if (rec == null) {
      rec = new SpeechRecognitionEngine();
    }
    using (rec) {
      rec.SetInputToDefaultAudioDevice();
      rec.LoadGrammar(new DictationGrammar());
      long lastLevelTick = 0;
      rec.AudioLevelUpdated += (s, e) => {
        long now = Environment.TickCount;
        if (now - lastLevelTick < 65) return;
        lastLevelTick = now;
        Console.Out.WriteLine("LEVEL:" + e.AudioLevel);
        Console.Out.Flush();
      };
      rec.SpeechHypothesized += (s, e) => {
        if (e.Result != null && !string.IsNullOrEmpty(e.Result.Text) && e.Result.Confidence >= 0.45f) {
          Console.Out.WriteLine("INTERIM:" + e.Result.Text);
          Console.Out.Flush();
        }
      };
      rec.SpeechRecognized += (s, e) => {
        if (e.Result != null && !string.IsNullOrEmpty(e.Result.Text) && e.Result.Confidence >= 0.45f) {
          Console.Out.WriteLine("FINAL:" + e.Result.Text);
          Console.Out.Flush();
        }
      };
      rec.RecognizeAsync(RecognizeMode.Multiple);
      Console.Out.WriteLine("READY");
      Console.Out.Flush();
      while (true) {
        string line = Console.In.ReadLine();
        if (line == null || line == "STOP") break;
      }
      try { rec.RecognizeAsyncCancel(); } catch {}
    }
  }
}
"@
[WinSpeechHost]::Run($env:APP_VOICE_LANG)
`;

export function registerVoiceIpc(getWindow: () => BrowserWindow | null): void {
  const sendEvent = (payload: Record<string, unknown>) => {
    const win = getWindow();
    if (win && !win.isDestroyed()) {
      try {
        win.webContents.send("voice://event", payload);
      } catch {
        // ignore window teardown
      }
    }
  };

  wrapIpcHandler("voice:start", (_event, args?: unknown) => {
    stopActiveVoiceProcess();
    if (process.platform !== "win32") {
      return { ok: false, reason: "unsupported-platform" };
    }
    const input = args && typeof args === "object" ? (args as Record<string, unknown>) : {};
    const lang = typeof input.lang === "string" ? input.lang.trim() : "";

    const encoded = Buffer.from(WIN_SPEECH_PS_SCRIPT, "utf16le").toString("base64");
    const proc = spawn(
      "powershell.exe",
      ["-NoProfile", "-NonInteractive", "-OutputFormat", "Text", "-EncodedCommand", encoded],
      {
        windowsHide: true,
        env: {
          ...process.env,
          ...(lang ? { APP_VOICE_LANG: lang } : {}),
        },
      },
    );
    activeVoiceProc = proc;

    let stdoutBuf = "";
    proc.stdout.on("data", (chunk: Buffer) => {
      stdoutBuf += chunk.toString("utf8");
      const lines = stdoutBuf.split(/\r?\n/);
      stdoutBuf = lines.pop() ?? "";
      for (const rawLine of lines) {
        const line = rawLine.trim();
        if (!line) continue;
        if (line === "READY") {
          sendEvent({ type: "ready" });
        } else if (line.startsWith("LEVEL:")) {
          const level = Number(line.slice(6)) || 0;
          sendEvent({ type: "level", level });
        } else if (line.startsWith("INTERIM:")) {
          sendEvent({ type: "interim", text: line.slice(8) });
        } else if (line.startsWith("FINAL:")) {
          sendEvent({ type: "final", text: line.slice(6) });
        }
      }
    });

    proc.stderr.on("data", (chunk: Buffer) => {
      const msg = chunk.toString("utf8").trim();
      if (!msg || msg.startsWith("#< CLIXML") || msg.startsWith("<Objs ")) return;
      sendEvent({ type: "error", message: msg });
    });

    proc.on("close", () => {
      if (activeVoiceProc === proc) activeVoiceProc = null;
      sendEvent({ type: "end" });
    });

    return { ok: true };
  });

  wrapIpcHandler("voice:stop", () => {
    stopActiveVoiceProcess();
    return { ok: true };
  });
}
