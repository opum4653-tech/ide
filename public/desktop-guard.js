 
 
(function () {
  var isElectron = Boolean(
    (typeof window !== "undefined" && window.process && window.process.type === "renderer") ||
      (typeof navigator !== "undefined" && navigator.userAgent && navigator.userAgent.includes("Electron")) ||
      (typeof window !== "undefined" && (window.electron || window.__ELECTRON_BRIDGE__)),
  );

  if (!isElectron) {
    (window || globalThis).__NINIDE_BROWSER_BLOCKED__ = true;
    var showBlockedScreen = function () {
      if (!document.body) return;
      document.body.innerHTML = [
        '<div style="display:flex;height:100vh;width:100vw;align-items:center;justify-content:center;background:#0f172a;color:#f8fafc;font-family:-apple-system,BlinkMacSystemFont,\'Segoe UI\',Roboto,sans-serif;text-align:center;padding:24px;box-sizing:border-box;user-select:none;">',
        '  <div style="max-width:560px;padding:40px 32px;border-radius:14px;background:#1e293b;border:1px solid #334155;box-shadow:0 12px 32px rgba(0,0,0,0.55);">',
        '    <img src="./assets/ninide-logo.svg" alt="NinIDE" style="width:76px;height:76px;margin-bottom:20px;pointer-events:none;-webkit-user-drag:none;" draggable="false" />',
        '    <h1 style="font-size:22px;margin:0 0 12px;font-weight:600;color:#ffffff;letter-spacing:-0.02em;">NinIDE Desktop Application</h1>',
        '    <p style="font-size:14px;line-height:1.6;color:#94a3b8;margin:0;">',
        '      NinIDE is architected exclusively as a native desktop application.<br />It cannot be run inside a web browser or served via localhost.',
        '    </p>',
        '  </div>',
        '</div>',
      ].join("");
    };

    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", showBlockedScreen);
    } else {
      showBlockedScreen();
    }
  }
})();
