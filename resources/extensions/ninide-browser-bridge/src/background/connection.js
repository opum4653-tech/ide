import { RECONNECT_DELAY_MS, normalizeConfig } from "../shared/config.js";

export class BridgeConnection {
  constructor({ runCommand, getVersion }) {
    this.runCommand = runCommand;
    this.getVersion = getVersion;
    this.ws = null;
    this.connected = false;
    this.lastError = "";
    this.reconnectTimer = null;
    this.config = normalizeConfig({});
  }

  async loadConfig() {
    try {
      const stored = await chrome.storage.local.get(["bridgePort", "bridgeToken"]);
      this.config = normalizeConfig({
        port: stored.bridgePort ?? this.config.port,
        token: stored.bridgeToken ?? this.config.token,
      });
    } catch {
      this.config = normalizeConfig({});
    }
  }

  sendRaw(message) {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      try {
        this.ws.send(JSON.stringify(message));
      } catch {
        // socket closed between checks
      }
    }
  }

  isConnected() {
    return this.connected;
  }

  isConnecting() {
    return Boolean(this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING));
  }

  sendPing() {
    this.sendRaw({ type: "ping" });
  }

  scheduleReconnect() {
    if (this.reconnectTimer) return;
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      this.connect();
    }, RECONNECT_DELAY_MS);
  }

  connect() {
    void this.loadConfig().then(() => {
      if (this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) return;
      let socket;
      try {
        socket = new WebSocket(`ws://127.0.0.1:${this.config.port}`);
      } catch (error) {
        this.lastError = String(error && error.message ? error.message : error);
        this.scheduleReconnect();
        return;
      }
      this.ws = socket;
      socket.onopen = () => {
        this.sendRaw({
          type: "hello",
          token: this.config.token,
          client: "ninide-browser-bridge",
          version: this.getVersion(),
        });
      };
      socket.onmessage = (event) => {
        void this.handleServerMessage(event.data);
      };
      socket.onclose = () => {
        if (this.ws === socket) this.ws = null;
        this.connected = false;
        this.scheduleReconnect();
      };
      socket.onerror = () => {
        this.lastError = "Cannot reach NinIDE on port " + this.config.port + ". Is the app running?";
      };
    });
  }

  async handleServerMessage(raw) {
    let msg;
    try {
      msg = JSON.parse(String(raw));
    } catch {
      return;
    }
    if (!msg || typeof msg !== "object") return;
    if (msg.type === "welcome") {
      this.connected = true;
      this.lastError = "";
      return;
    }
    if (msg.type === "error") {
      this.lastError = String(msg.message || "Bridge rejected the connection.");
      return;
    }
    if (msg.type === "pong") return;
    if (typeof msg.id !== "string") return;
    try {
      const result = await this.runCommand(String(msg.command || ""), msg.params || {});
      this.sendRaw({ id: msg.id, ok: true, result: result === undefined ? null : result });
    } catch (error) {
      this.sendRaw({ id: msg.id, ok: false, error: String(error && error.message ? error.message : error) });
    }
  }

  getStatus() {
    return {
      connected: this.connected,
      port: this.config.port,
      token: this.config.token,
      lastError: this.lastError,
    };
  }

  async saveConfig(port, token) {
    const next = normalizeConfig({ port, token });
    await chrome.storage.local.set({ bridgePort: next.port, bridgeToken: next.token });
    this.config = next;
    this.lastError = "";
    if (this.ws) {
      try {
        this.ws.close();
      } catch {
        // ignore
      }
      this.ws = null;
    }
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    this.connect();
  }
}
