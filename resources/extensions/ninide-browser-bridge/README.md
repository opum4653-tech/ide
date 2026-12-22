# NinIDE Browser Bridge extension

This unpacked Chrome extension lets the NinIDE agent work inside your own
browser (Chrome, Edge, Brave or Chromium) that runs outside NinIDE.

The extension opens a local WebSocket to NinIDE (`ws://127.0.0.1:47823`) and
runs page commands from the agent: open/switch tabs, read the page, click,
fill inputs, select options, press keys, scroll, wait, run JavaScript and take
screenshots.

The port and token are built in. The browser agent connects automatically after
the extension is loaded. You do not need to enter the port or token.

## Folder structure

```text
manifest.json
src/
  background/   background service worker, connection and page commands
  popup/        toolbar popup (status, built-in port and token)
  shared/       default port/token and URL/selector helpers
test/           automated extension tests (Node test runner)
```

## Install (one time)

1. Start NinIDE.
2. Open the Browser panel and click **Extension setup**. NinIDE opens the
   extension folder and the browser's extensions page.
   - You can also use the folder `resources/extensions/ninide-browser-bridge`
     in the NinIDE source tree.
3. In the browser, turn on **Developer mode**.
4. Click **Load unpacked** and select the `ninide-browser-bridge` folder.
5. The extension connects automatically with the built-in port and token.

Chrome 137 and later ignore `--load-extension`. Load the folder manually once
with the steps above. The browser keeps the extension after restart.

## Tests

Run the extension tests from the repository root:

```bash
node --test resources/extensions/ninide-browser-bridge/test
```

## Security

- The server listens on `127.0.0.1` only.
- Every connection must send the token that NinIDE saved in
  `agentHome/browser/bridge.json`. A wrong token is closed with code 1008.
- The extension only opens `http://` and `https://` URLs.
