/*---------------------------------------------------------------------------------------------
 *  Copyright (c) NinIDE Corporation. All rights reserved.
 *  Licensed under the MIT License (Electron, React, TypeScript, Vite, and MIT-licensed VS Code / xterm.js components). See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

export function buildOverlayHtml(initialDark: boolean): string {
  const defaults = initialDark
    ? {
        cardBg: "rgba(30, 30, 30, 0.96)",
        border: "rgba(255, 255, 255, 0.14)",
        text: "rgba(228, 228, 231, 0.9)",
        stopBg: "rgba(255, 255, 255, 0.94)",
        stopFg: "rgba(15, 23, 42, 0.98)",
        tipBg: "rgba(37, 37, 38, 0.98)",
        tipFg: "rgba(244, 244, 245, 0.98)",
        cursorFill: "rgb(255, 255, 255)",
        cursorStroke: "rgb(24, 24, 27)",
        ripple: "rgb(56, 189, 248)",
      }
    : {
        cardBg: "rgba(255, 255, 255, 0.96)",
        border: "rgba(0, 0, 0, 0.12)",
        text: "rgba(63, 63, 70, 0.92)",
        stopBg: "rgba(24, 24, 27, 0.94)",
        stopFg: "rgba(255, 255, 255, 0.98)",
        tipBg: "rgba(255, 255, 255, 0.98)",
        tipFg: "rgba(24, 24, 27, 0.96)",
        cursorFill: "rgb(24, 24, 27)",
        cursorStroke: "rgb(255, 255, 255)",
        ripple: "rgb(37, 99, 235)",
      };

  const html = `<!doctype html>
<html>
<head>
<meta charset="utf-8">
<style>
  :root {
    --ov-card-bg: ${defaults.cardBg};
    --ov-border: ${defaults.border};
    --ov-text: ${defaults.text};
    --ov-stop-bg: ${defaults.stopBg};
    --ov-stop-fg: ${defaults.stopFg};
    --ov-tip-bg: ${defaults.tipBg};
    --ov-tip-fg: ${defaults.tipFg};
    --ov-cursor-fill: ${defaults.cursorFill};
    --ov-cursor-stroke: ${defaults.cursorStroke};
    --ov-ripple: ${defaults.ripple};
  }
  * { box-sizing: border-box; user-select: none; -webkit-user-select: none; }
  html, body {
    margin: 0;
    padding: 0;
    width: 100%;
    height: 100%;
    overflow: hidden;
    background: rgba(0, 0, 0, 0.01);
    cursor: not-allowed;
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
  }
  .lock-shield {
    position: fixed;
    inset: 0;
    background: rgba(0, 0, 0, 0.01);
    cursor: not-allowed;
  }
  .drag-layer {
    position: fixed;
    inset: 0;
    width: 100%;
    height: 100%;
    pointer-events: none;
    z-index: 2;
  }
  .agent-cursor {
    position: fixed;
    left: 0;
    top: 0;
    pointer-events: none;
    z-index: 3;
    opacity: 0;
    transform: translate3d(-80px, -80px, 0);
    transition: transform 220ms cubic-bezier(0.22, 1, 0.36, 1), opacity 140ms ease;
    will-change: transform, opacity;
  }
  .agent-cursor[data-visible="true"] {
    opacity: 1;
  }
  .agent-cursor__svg {
    display: block;
    filter: drop-shadow(0 2px 4px rgba(0, 0, 0, 0.25));
  }
  .cursor-tag {
    position: absolute;
    left: 16px;
    top: 16px;
    padding: 2px 6px;
    border-radius: 5px;
    border: 1px solid var(--ov-border);
    background: var(--ov-card-bg);
    color: var(--ov-tip-fg);
    font-size: 10px;
    font-weight: 500;
    white-space: nowrap;
    max-width: 150px;
    overflow: hidden;
    text-overflow: ellipsis;
    opacity: 0;
    transition: opacity 120ms ease;
  }
  .cursor-tag[data-open="true"] {
    opacity: 1;
  }
  .cursor-ripple {
    position: fixed;
    left: 0;
    top: 0;
    width: 22px;
    height: 22px;
    margin: -11px 0 0 -11px;
    border-radius: 999px;
    border: 2px solid var(--ov-ripple);
    background: rgba(37, 99, 235, 0.14);
    pointer-events: none;
    z-index: 2;
    opacity: 0;
    transform: translate3d(-80px, -80px, 0) scale(0.45);
  }
  .cursor-ripple--anim {
    animation: ovRipple 420ms ease-out forwards;
  }
  @keyframes ovRipple {
    0% { opacity: 0.9; transform: translate3d(var(--rx, 0px), var(--ry, 0px), 0) scale(0.45); }
    100% { opacity: 0; transform: translate3d(var(--rx, 0px), var(--ry, 0px), 0) scale(1.9); }
  }
  .capsule-wrap {
    position: fixed;
    left: 50%;
    bottom: 14px;
    transform: translateX(-50%);
    z-index: 4;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 6px;
  }
  .ov-tooltip {
    padding: 4px 8px;
    border-radius: 6px;
    border: 1px solid var(--ov-border);
    background: var(--ov-tip-bg);
    color: var(--ov-tip-fg);
    font-size: 11px;
    line-height: 1.35;
    white-space: nowrap;
    pointer-events: none;
    opacity: 0;
    transform: translateY(4px);
    transition: opacity 120ms ease, transform 120ms ease;
  }
  .ov-tooltip[data-open="true"] {
    opacity: 1;
    transform: translateY(0);
  }
  .capsule {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    padding: 4px 5px 4px 10px;
    border-radius: 999px;
    background: var(--ov-card-bg);
    border: 1px solid var(--ov-border);
    cursor: default;
  }
  .pulse-glyph {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    color: var(--ov-text);
    animation: ovPulse 1.6s ease-in-out infinite;
    cursor: default;
  }
  @keyframes ovPulse {
    0%, 100% { opacity: 0.45; }
    50% { opacity: 1; }
  }
  .stop-btn {
    width: 26px;
    height: 26px;
    border: none;
    border-radius: 50%;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    background: var(--ov-stop-bg);
    color: var(--ov-stop-fg);
    cursor: pointer;
    padding: 0;
    transition: opacity 120ms ease, transform 120ms ease;
  }
  .stop-btn:hover { opacity: 0.88; }
  .stop-btn:active { transform: scale(0.95); }
</style>
</head>
<body>
  <div class="lock-shield" aria-label="Browser viewport locked while Browser Agent is running"></div>
  <svg id="drag-layer" class="drag-layer" aria-hidden="true">
    <line id="drag-line" x1="0" y1="0" x2="0" y2="0" stroke="var(--ov-ripple)" stroke-width="2" stroke-dasharray="4 3" opacity="0" />
  </svg>
  <div id="cursor-ripple" class="cursor-ripple" aria-hidden="true"></div>
  <div id="agent-cursor" class="agent-cursor" data-visible="false" aria-hidden="true">
    <svg class="agent-cursor__svg" width="22" height="22" viewBox="0 0 24 24" fill="none">
      <path d="M4 3L19 11.2L12.1 13.4L9.8 20L4 3Z" fill="var(--ov-cursor-fill)" stroke="var(--ov-cursor-stroke)" stroke-width="1.6" stroke-linejoin="round" />
    </svg>
    <span id="cursor-tag" class="cursor-tag" data-open="false"></span>
  </div>
  <div class="capsule-wrap">
    <div id="ov-tip" class="ov-tooltip" role="tooltip" data-open="false"></div>
    <div class="capsule" role="toolbar" aria-label="Browser Agent Controls">
      <span id="ov-glyph" class="pulse-glyph" data-tip="Browser agent active">
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <circle cx="12" cy="12" r="9"></circle>
          <path d="M12 3a14 14 0 0 0 0 18"></path>
          <path d="M12 3a14 14 0 0 1 0 18"></path>
          <path d="M3 12h18"></path>
        </svg>
      </span>
      <button id="ninide-browser-stop" class="stop-btn" type="button" data-tip="Stop browser agent" aria-label="Stop browser agent">
        <svg width="11" height="11" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
          <rect x="4" y="4" width="16" height="16" rx="2"></rect>
        </svg>
      </button>
    </div>
  </div>
  <script>
    (function () {
      var tip = document.getElementById("ov-tip");
      var stopBtn = document.getElementById("ninide-browser-stop");
      var glyph = document.getElementById("ov-glyph");
      var cursorEl = document.getElementById("agent-cursor");
      var tagEl = document.getElementById("cursor-tag");
      var rippleEl = document.getElementById("cursor-ripple");
      var dragLine = document.getElementById("drag-line");
      var lastPulse = 0;
      var timer = null;
      function showTip(text) {
        if (timer) clearTimeout(timer);
        timer = setTimeout(function () {
          tip.textContent = text;
          tip.setAttribute("data-open", "true");
        }, 160);
      }
      function hideTip() {
        if (timer) { clearTimeout(timer); timer = null; }
        tip.setAttribute("data-open", "false");
      }
      window.__setAgentCursor = function (payload) {
        if (!payload || typeof payload.x !== "number" || typeof payload.y !== "number") {
          cursorEl.setAttribute("data-visible", "false");
          tagEl.setAttribute("data-open", "false");
          dragLine.setAttribute("opacity", "0");
          return;
        }
        var x = Math.round(payload.x);
        var y = Math.round(payload.y);
        cursorEl.style.transform = "translate3d(" + x + "px," + y + "px,0)";
        cursorEl.setAttribute("data-visible", "true");
        if (payload.label) {
          tagEl.textContent = String(payload.label);
          tagEl.setAttribute("data-open", "true");
        } else {
          tagEl.setAttribute("data-open", "false");
        }
        if (typeof payload.dragFromX === "number" && typeof payload.dragFromY === "number") {
          dragLine.setAttribute("x1", String(Math.round(payload.dragFromX)));
          dragLine.setAttribute("y1", String(Math.round(payload.dragFromY)));
          dragLine.setAttribute("x2", String(x));
          dragLine.setAttribute("y2", String(y));
          dragLine.setAttribute("opacity", "0.85");
        } else {
          dragLine.setAttribute("opacity", "0");
        }
        if (typeof payload.pulse === "number" && payload.pulse !== lastPulse) {
          lastPulse = payload.pulse;
          rippleEl.style.setProperty("--rx", x + "px");
          rippleEl.style.setProperty("--ry", y + "px");
          rippleEl.classList.remove("cursor-ripple--anim");
          void rippleEl.offsetWidth;
          rippleEl.classList.add("cursor-ripple--anim");
        }
      };
      [stopBtn, glyph].forEach(function (el) {
        el.addEventListener("mouseenter", function () { showTip(el.getAttribute("data-tip") || ""); });
        el.addEventListener("mouseleave", hideTip);
        el.addEventListener("focus", function () { showTip(el.getAttribute("data-tip") || ""); });
        el.addEventListener("blur", hideTip);
      });
      stopBtn.addEventListener("click", function (ev) {
        ev.preventDefault();
        ev.stopPropagation();
        hideTip();
        window.location.hash = "#stop-" + Date.now();
      });
    })();
  </script>
</body>
</html>`;
  return `data:text/html;charset=utf-8,${encodeURIComponent(html)}`;
}
