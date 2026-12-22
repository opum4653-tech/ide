import { normalizeConfig } from "../shared/config.js";

const defaults = normalizeConfig({});
const dot = document.getElementById("dot");
const statusText = document.getElementById("statusText");
const portInput = document.getElementById("port");
const tokenInput = document.getElementById("token");
const saveButton = document.getElementById("save");

if (!portInput.value) portInput.value = String(defaults.port);
if (!tokenInput.value) tokenInput.value = defaults.token;

function refresh() {
  chrome.runtime.sendMessage({ type: "get-status" }, (res) => {
    if (!res) {
      statusText.textContent = "Bridge is starting…";
      dot.className = "dot";
      return;
    }
    portInput.value = String(res.port || defaults.port);
    if (!tokenInput.value) tokenInput.value = res.token || defaults.token;
    if (res.connected) {
      dot.className = "dot on";
      statusText.textContent = "Connected to NinIDE";
    } else {
      dot.className = "dot";
      statusText.textContent = res.lastError ? "Not connected: " + res.lastError : "Waiting for NinIDE…";
    }
  });
}

saveButton.addEventListener("click", () => {
  statusText.textContent = "Saving…";
  chrome.runtime.sendMessage(
    { type: "save-config", port: Number(portInput.value), token: tokenInput.value.trim() },
    () => {
      setTimeout(refresh, 600);
    },
  );
});

refresh();
setInterval(refresh, 1500);
