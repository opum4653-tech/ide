import { BridgeConnection } from "./connection.js";
import { runCommand } from "./commands.js";

const KEEPALIVE_MS = 20000;

const connection = new BridgeConnection({
  runCommand,
  getVersion: () => chrome.runtime.getManifest().version,
});

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (!message || typeof message !== "object") return false;
  if (message.type === "get-status") {
    sendResponse(connection.getStatus());
    return false;
  }
  if (message.type === "save-config") {
    void connection.saveConfig(message.port, message.token).then(() => sendResponse({ ok: true }));
    return true;
  }
  return false;
});

chrome.runtime.onStartup.addListener(() => connection.connect());
chrome.runtime.onInstalled.addListener(() => connection.connect());

setInterval(() => {
  if (connection.isConnected()) connection.sendPing();
  else if (!connection.isConnecting()) connection.connect();
}, KEEPALIVE_MS);

connection.connect();
