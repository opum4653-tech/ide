 
 
 
 
 
 

import { _electron as electron } from "playwright";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { homedir } from "node:os";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";

const root = dirname(dirname(dirname(fileURLToPath(import.meta.url))));
const userData = mkdtempSync(join(tmpdir(), "ninide-agent-workbench-"));
writeFileSync(join(userData, "pi-env.json"), JSON.stringify({ model: "smoke" }, null, 2));
 
 
 
 
 
 
 
const realProfileHome = join(homedir(), ".pi", "agent");
const realProfileDir = join(realProfileHome, "profiles", "desktop");
const realProfileJson = join(realProfileDir, "package.json");
const profileSnapshot = readFileSync(realProfileJson, "utf8");
let profileMuted = true;
try {
  const parsed = JSON.parse(profileSnapshot);
  parsed.ninide = parsed.ninide ?? { profile: {} };
  parsed.ninide.profile = parsed.ninide.profile ?? {};
  parsed.ninide.profile.piExtensions = [
    { id: "pi-goal-list-loop-audit", source: "pi-goal-list-loop-audit", enabled: true },
  ];
  mkdirSync(realProfileDir, { recursive: true });
  writeFileSync(realProfileJson, JSON.stringify(parsed, null, 2));
} catch (e) {
  profileMuted = false;
  console.warn(`[diag] could not mutate real profile: ${e.message}`);
}
const restoreProfile = () => {
  if (!profileMuted) return;
  try {
    writeFileSync(realProfileJson, profileSnapshot);
  } catch {}
};
process.on("exit", restoreProfile);
process.on("SIGINT", () => { restoreProfile(); process.exit(130); });

const electronBin = join(root, "node_modules", ".bin", "electron");

const findings = { consoleErrors: [], consoleWarnings: [], pageErrors: [], ipcErrors: [], chatMessages: [], toolCalls: [], sidebarSessions: 0, sidebarWorkspaces: 0, sidebarArchived: 0 };
let stepCount = 0;

function step(name, fn) {
  stepCount++;
  return async (...args) => {
    const start = Date.now();
    try {
      const out = await Promise.race([
        fn(...args),
        new Promise((_, rej) => setTimeout(() => rej(new Error("TIMEOUT 30s")), 30000)),
      ]);
      console.log(`[${stepCount}] ✓ ${name} (${Date.now() - start}ms)`);
      return out;
    } catch (e) {
      console.log(`[${stepCount}] ✗ ${name} — ${e.message}`);
      findings.ipcErrors.push({ step: name, error: e.message });
      throw e;
    }
  };
}

async function main() {
  console.log("=== Agent Workbench Diagnostic ===");
  console.log(`userData: ${userData}`);
  const app = await electron.launch({
    executablePath: electronBin,
    args: [join(root, "dist/main/index.js"), "--user-data-dir=" + userData, "--no-sandbox", "--disable-gpu"],
    cwd: root,
    env: { ...process.env, NODE_ENV: "development", NINIDE_USER_DATA: userData },
  });
  const window = await app.firstWindow({ timeout: 15000 });
  await window.waitForLoadState("domcontentloaded");
  await window.waitForTimeout(3000);  

   
  window.on("console", (msg) => {
    const type = msg.type();
    const text = msg.text();
    if (type === "error") findings.consoleErrors.push(text);
    else if (type === "warning") findings.consoleWarnings.push(text);
  });
  window.on("pageerror", (err) => findings.pageErrors.push(err.message));

   
  await step("window + sidebar visible", async () => {
    const sidebarText = await window.locator("body").textContent({ timeout: 5000 });
    if (!sidebarText || sidebarText.length < 100) throw new Error("sidebar text empty");
    return sidebarText.slice(0, 200);
  })();

   
  await step("agent:init via IPC", async () => {
    return await window.evaluate(async () => {
      try {
        // @ts-ignore — preload exposes window.api.agent.init
        const result = await window.api?.agent?.init?.();
        return result ?? "(no init method)";
      } catch (e) {
        return "init.error: " + (e.message || String(e));
      }
    });
  })();

   
  const sessions = await step("sessions:list via IPC", async () => {
    return await window.evaluate(async () => {
      try {
        const result = await window.api?.sessions?.list?.("/tmp");
        return Array.isArray(result) ? { count: result.length, sample: result.slice(0, 3) } : result;
      } catch (e) {
        return "list.error: " + (e.message || String(e));
      }
    });
  })();
  findings.sidebarSessions = (sessions && typeof sessions === "object" && sessions.count) || 0;
  console.log(`  sessions:list → count=${findings.sidebarSessions}`);

   
   
   
  const inventory = await step("agent:plugin-inventory (G-1d tool visibility)", async () => {
    return await window.evaluate(async () => {
      try {
        const result = await window.api?.agent?.pluginInventory?.();
        if (!result || typeof result !== "object") return { entries: [], piExtensions: [], renderers: [] };
        const counts = {};
        for (const [k, v] of Object.entries(result)) {
          if (Array.isArray(v)) counts[k] = v.length;
          else if (v && typeof v === "object") counts[k] = "(object:" + Object.keys(v).length + ")";
          else counts[k] = typeof v;
        }
        return {
          entries: Array.isArray(result.entries) ? result.entries : [],
          piExtensions: Array.isArray(result.piExtensions) ? result.piExtensions : [],
          renderers: Array.isArray(result.renderers) ? result.renderers : [],
          providers: Array.isArray(result.providers) ? result.providers : [],
          _counts: counts,
          _allKeys: Object.keys(result),
        };
      } catch (e) {
        return "inventory.error: " + (e.message || String(e));
      }
    });
  })();
  if (inventory && typeof inventory === "object" && !Array.isArray(inventory) && inventory._counts) {
    console.log(`  inventory keys: [${inventory._allKeys.join(", ")}]`);
    console.log(`  inventory counts: ${JSON.stringify(inventory._counts)}`);
  }
  if (inventory && typeof inventory === "object" && Array.isArray(inventory.piExtensions)) {
     
    const g1dTools = inventory.piExtensions
      .filter((p) => typeof p?.id === "string" && (p.id.startsWith("ninide_") || p.id.startsWith("ninide-pi-")))
      .map((p) => p.id);
    const allPiIds = inventory.piExtensions.map((p) => p?.id ?? "(no-id)");
    const builtinEntries = inventory.entries.filter((p) => p?.builtIn).map((p) => p.id);
    const entryIds = inventory.entries.map((p) => p?.id ?? "(no-id)");
    console.log(`  piExtensions: ${inventory.piExtensions.length} total`);
    console.log(`  G-1d tools visible: [${g1dTools.join(", ")}]`);
    console.log(`  all pi ids: [${allPiIds.join(", ")}]`);
    console.log(`  entries: ${inventory.entries.length} → [${entryIds.join(", ")}]`);
    console.log(`  builtins: [${builtinEntries.join(", ")}]`);
    findings.g1dToolCount = g1dTools.length;
    findings.g1dTools = g1dTools;
    findings.allPiIds = allPiIds;
    findings.inventoryEntries = entryIds;
  }

   
  await step("count sidebar nav buttons", async () => {
    return await window.evaluate(() => {
      return document.querySelectorAll("button, [role=button], a[href]").length;
    });
  })();

   
  const sessionId = await step("agent:new-session", async () => {
    return await window.evaluate(async () => {
      try {
        const result = await window.api?.agent?.newSession?.("/tmp");
        return result?.sessionId ?? result?.id ?? result ?? "(no sessionId)";
      } catch (e) {
        return "newSession.error: " + (e.message || String(e));
      }
    });
  })();
  console.log(`  agent:new-session → sessionId=${typeof sessionId === "string" ? sessionId : JSON.stringify(sessionId).slice(0, 80)}`);

   
   
  const promptResult = await step("agent:prompt with real message", async () => {
    return await window.evaluate(async (sid) => {
      try {
        const p = window.api?.agent?.prompt?.("ping", typeof sid === "string" ? sid : undefined);
        const abortTimer = new Promise((res) => setTimeout(() => res("ABORTED-AFTER-8s"), 8000));
        const outcome = await Promise.race([p, abortTimer]);
        try { await window.api?.agent?.abort?.(typeof sid === "string" ? sid : undefined); } catch {}
        return outcome === "ABORTED-AFTER-8s" ? { aborted: true, partial: true } : (outcome?.text ? { text: outcome.text.slice(0, 200) } : outcome);
      } catch (e) {
        return "prompt.error: " + (e.message || String(e));
      }
    }, sessionId);
  })();
  console.log(`  agent:prompt → ${JSON.stringify(promptResult).slice(0, 200)}`);

   
   
   
   
   
   
   
   
  const postSessionCount = await step("sessions:list after new-session (H-3 verification)", async () => {
    return await window.evaluate(async () => {
      try {
        const list = await window.api?.invoke?.("sessions:list", "/tmp");
        return Array.isArray(list) ? { count: list.length, first: list[0]?.sessionId } : { count: -1, raw: String(list) };
      } catch (e) {
        return { count: -2, error: e.message || String(e) };
      }
    });
  })();
  console.log(`  post-new-session list → ${JSON.stringify(postSessionCount)}`);
  findings.sidebarSessions = typeof postSessionCount === "object" ? (postSessionCount.count ?? 0) : 0;

   

   
  await step("marketplace_scan via IPC", async () => {
    return await window.evaluate(async () => {
      try {
        const result = await window.api?.resources?.marketplaceScan?.();
        return result ? { sourceCount: result.sources?.length ?? 0, plugins: result.sources?.[0]?.plugins?.length ?? 0 } : "(none)";
      } catch (e) {
        return "scan.error: " + (e.message || String(e));
      }
    });
  })();

   
   
   
   
   
  const toolsListResult = await step("verify G-1d pi tools reachable", async () => {
    return await window.evaluate(async () => {
       
       
       
       
       
      const direct = await window.api?.agent?.toolsList?.().catch((e) => ({ error: e.message || String(e) }));
      const generic = await window.api?.invoke?.("agent:tools-list").catch((e) => ({ error: e.message || String(e) }));
      const tools = Array.isArray(direct) ? direct : (Array.isArray(generic) ? generic : null);
      if (!tools) {
        return { ok: false, direct: typeof direct, generic: typeof generic, directSample: String(direct).slice(0, 120), genericSample: String(generic).slice(0, 120) };
      }
       
       
      const ninidePrefix = /^(ninide_|calendar_|team_|buddy_|email_|mcp_)/;
      const adapter = tools.filter((t) => t?.source === "ninide");
      const piNative = tools.filter((t) => t?.source === "pi");
      const ninideLike = tools.filter((t) => ninidePrefix.test(t?.name ?? ""));
      return {
        total: tools.length,
        adapterCount: adapter.length,
        piCount: piNative.length,
        ninideLikeCount: ninideLike.length,
        adapter: adapter.map((t) => t?.name ?? "(no-name)"),
        piSample: piNative.slice(0, 6).map((t) => t?.name ?? "(no-name)"),
        ninideLike: ninideLike.map((t) => t?.name ?? "(no-name)").slice(0, 12),
        sample: tools.slice(0, 3).map((t) => ({ name: t?.name, source: t?.source })),
      };
    });
  })();

   
   
   
   
   
   
   
   
   
   
   
   
   
   
   
   
   
   
   
  const phaseI4Result = await step("Phase I.4: 5-step pi-priority loader verification", async () => {
    return await window.evaluate(async () => {
      const out = { steps: [] };
      const inv = await window.api?.agent?.pluginInventory?.();
      const inventoryPi = Array.isArray(inv?.piExtensions) ? inv.piExtensions : [];

       
      out.steps.push({
        step: "1.inventoryLength",
        value: inventoryPi.length,
        pass: inventoryPi.length >= 1,
      });

       
      const ids = inventoryPi.map((p) => p?.id).filter(Boolean);
      out.steps.push({
        step: "2.specIdMatches",
        value: ids,
        pass: ids.includes("pi-goal-list-loop-audit"),
      });

       
       
       
      const direct = await window.api?.agent?.toolsList?.().catch((e) => ({ error: e.message }));
      const tools = Array.isArray(direct) ? direct : [];
      const goalTools = tools.filter((t) => /goal/i.test(t?.name ?? ""));
      out.steps.push({
        step: "3.toolsContainGoalCapability",
        value: { total: tools.length, goalTools: goalTools.map((t) => t.name) },
        pass: goalTools.length >= 1,
      });

       
      const invKeys = inv ? Object.keys(inv) : [];
      out.steps.push({
        step: "4.inventoryShape",
        value: invKeys,
        pass: invKeys.includes("entries") && invKeys.includes("piExtensions"),
      });

       
       
       
       
       
       
      const writtenMatch = inventoryPi.some((p) => p?.id === "pi-goal-list-loop-audit");
      out.steps.push({
        step: "5.profileFileToLoaderRoundTrip",
        value: writtenMatch,
        pass: writtenMatch,
      });
      return out;
    });
  })();
  console.log(`  Phase I.4: ${JSON.stringify(phaseI4Result)}`);

   
  const screenshotPath = `/tmp/ninide-agent-workbench-${Date.now()}.png`;
  await window.screenshot({ path: screenshotPath, fullPage: false });
  console.log(`Screenshot: ${screenshotPath}`);

  await app.close();
  console.log("\n=== FINDINGS ===");
  console.log("Sidebar sessions:", findings.sidebarSessions);
  console.log("G-1d adapter tools visible:", findings.g1dToolCount ?? 0);
  console.log("  →", (findings.g1dTools ?? []).join(", ") || "(none — adapter tools register on ExtensionAPI, not as inventory entries)");
  console.log("All pi extension ids:", (findings.allPiIds ?? []).length);
  console.log("  →", (findings.allPiIds ?? []).join(", ") || "(none — fresh launch: no pi extension packages installed)");
  console.log("Inventory entries (Cordis + dsh):", (findings.inventoryEntries ?? []).length);
  if (phaseI4Result && typeof phaseI4Result === "object" && Array.isArray(phaseI4Result.steps)) {
    const passed = phaseI4Result.steps.filter((s) => s.pass).length;
    const total = phaseI4Result.steps.length;
    console.log(`Phase I.4 priority loader verification: ${passed}/${total} steps passed`);
    for (const s of phaseI4Result.steps) {
      console.log(`  ${s.pass ? "✓" : "✗"} ${s.step} → ${JSON.stringify(s.value).slice(0, 120)}`);
    }
  }
   
  if (toolsListResult && typeof toolsListResult === "object") {
    console.log("H-2 agent:tools-list result:");
    if (toolsListResult.ok === false) {
      console.log(`  ERROR: ${toolsListResult.directSample ?? "?"} | generic: ${toolsListResult.genericSample ?? "?"}`);
    } else {
      console.log(`  total=${toolsListResult.total ?? "?"}, source=pi: ${toolsListResult.piCount ?? "?"}, source=ninide: ${toolsListResult.adapterCount ?? "?"}`);
       
       
       
      console.log(`  ninide-named (true origin, regardless of source tag): ${toolsListResult.ninideLikeCount ?? "?"}`);
      if (Array.isArray(toolsListResult.ninideLike)) console.log(`    ${toolsListResult.ninideLike.join(", ")}${toolsListResult.ninideLikeCount > 12 ? ", ..." : ""}`);
      if (Array.isArray(toolsListResult.sample)) console.log(`  first 3 raw: ${JSON.stringify(toolsListResult.sample)}`);
    }
  }
  console.log("Console errors:", findings.consoleErrors.length);
  findings.consoleErrors.slice(0, 5).forEach((e) => console.log("  -", e.slice(0, 200)));
  console.log("Page errors:", findings.pageErrors.length);
  findings.pageErrors.slice(0, 5).forEach((e) => console.log("  -", e.slice(0, 200)));
  console.log("IPC errors:", findings.ipcErrors.length);
  findings.ipcErrors.forEach((e) => console.log("  -", e.step, "::", e.error.slice(0, 200)));
}

main().catch((e) => { console.error("FATAL:", e); process.exit(1); });
