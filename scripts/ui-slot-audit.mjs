#!/usr/bin/env node
 
































import { readFileSync, readdirSync, statSync, existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const UI_DIR = join(ROOT, "packages", "ui");
const SKIP_DIRS = new Set(["node_modules", "dist", "out", ".git", ".worktrees"]);

function walk(dir, out = []) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (SKIP_DIRS.has(entry.name)) continue;
    const p = join(dir, entry.name);
    if (entry.isDirectory()) walk(p, out);
    else if (/\.(ts|tsx|mjs|js|jsx)$/.test(entry.name)) out.push(p);
  }
  return out;
}

 






function stripComments(text) {
  return text
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/(^|[^:"'`\\])\/\/[^\n]*/g, "$1");
}

const files = [];
for (const root of ["src/ninide/workbench/ui", "src", "packages/bundle", "packages/runtime"]) {
  const p = join(ROOT, root);
  if (existsSync(p)) {
    const st = statSync(p);
    if (st.isDirectory()) walk(p, files);
    else files.push(p);
  }
}

const declared = new Map();  
const registered = new Map();  
const consumed = new Map();  
 
const meta = new Map();

const pkgOf = (file) => {
  const m = file.match(/\/packages\/ui\/(ninide-ui-[^/]+)\//);
   
   
   
  if (m) return "@ninide/" + m[1].replace(/^ninide-ui-/, "ui-");
  return file.startsWith(join(ROOT, "src")) ? "app(src)" : "host";
};

const metaOf = (name) => {
  if (!meta.has(name)) meta.set(name, {});
  return meta.get(name);
};

 






function objectBody(src, openBraceIndex) {
  let depth = 0;
  for (let i = openBraceIndex; i < src.length; i += 1) {
    const ch = src[i];
    if (ch === "{") depth += 1;
    else if (ch === "}") {
      depth -= 1;
      if (depth === 0) return src.slice(openBraceIndex + 1, i);
    }
  }
  return "";
}

 
const fieldOf = (body, field) =>
  body.match(new RegExp(`\\b${field}\\s*:\\s*"([^"]+)"`))?.[1];

const SLOT_NAME_RE = /^[a-z][a-z0-9-]*(?:\.[a-z0-9-]+)*$/;

const DECL_RE = /^\s*"([a-z][a-z0-9-]*(?:\.[a-z0-9-]+)*)"\s*:\s*\{/gm;
 
const REG_OBJ_RE = /\.register\(\s*\{/g;
const REG_STR_RE = /\.register\(\s*"([^"]+)"/g;
const CONS_RE = /useSlot(?:PayloadValues|Components|Entries|Payloads|Component|List)(?:<[^"]*?>)?\(\s*"([^"]+)"/g;
const OUTLET_RE = /<SlotOutlet[^>]*?name="([^"]+)"/g;
const GET_RE = /(?:slotCore|core)\.get\(\s*"([^"]+)"/g;

 









const RENDERER_KIND_RE = /useRendererContributions\(\s*"([^"]+)"\s*\)/g;
const RENDERER_SLOT_RE = /useRendererSlot(?:Entries)?\(\s*"([^"]+)"\s*\)/g;
const rendererKindConsumers = new Map();  
const rendererSlotConsumers = new Map();  

 
function readRendererKinds() {
  const p = join(ROOT, "packages", "renderer", "ninide-renderer-host", "src", "index.ts");
  if (!existsSync(p)) return [];
  const src = readFileSync(p, "utf8");
  const m = src.match(/kind:\s*("(?:[a-z][a-z0-9-]*)"(?:\s*\|\s*"[a-z][a-z0-9-]*")+)/);
  if (!m) return [];
  return m[1]
    .split("|")
    .map((part) => part.trim().replace(/"/g, ""))
    .filter(Boolean);
}
const RENDERER_KINDS = readRendererKinds();

for (const file of files) {
  if (/\.test\.(ts|tsx|mjs|js)$/.test(file)) continue;
  let src;
  try {
    src = readFileSync(file, "utf8");
  } catch {
    continue;
  }
   
   
   
   
   
   
   
  src = stripComments(src);
  const add = (map, name, value) => {
    if (!map.has(name)) map.set(name, new Set());
    map.get(name).add(value);
  };
   
  if (/declare module "@ninide\/ui-slots"/.test(src)) {
    const block = src.slice(src.indexOf('declare module "@ninide/ui-slots"'));
    for (const m of block.matchAll(DECL_RE)) {
      add(declared, m[1], file);
       
      const body = objectBody(block, m.index + m[0].length - 1);
      const entry = metaOf(m[1]);
      entry.kind ??= fieldOf(body, "kind");
      entry.scope ??= fieldOf(body, "scope");
      entry.hasOwner ||= /^\s*owner\??\s*:/m.test(body);
    }
  }
   
  for (const m of src.matchAll(REG_OBJ_RE)) {
    const body = objectBody(src, m.index + m[0].length - 1);
    const name = fieldOf(body, "name");
    if (!name || !SLOT_NAME_RE.test(name)) continue;
    add(registered, name, pkgOf(file));
    const entry = metaOf(name);
     
    entry.regKind ??= fieldOf(body, "kind");
    entry.regScope ??= fieldOf(body, "scope");
  }
   
  for (const m of src.matchAll(REG_STR_RE)) {
    if (!SLOT_NAME_RE.test(m[1])) continue;
    add(registered, m[1], pkgOf(file));
  }
  for (const m of src.matchAll(CONS_RE)) add(consumed, m[1], pkgOf(file));
  for (const m of src.matchAll(OUTLET_RE)) add(consumed, m[1], pkgOf(file));
  for (const m of src.matchAll(GET_RE)) add(consumed, m[1], pkgOf(file));
  for (const m of src.matchAll(RENDERER_KIND_RE)) add(rendererKindConsumers, m[1], pkgOf(file));
  for (const m of src.matchAll(RENDERER_SLOT_RE)) add(rendererSlotConsumers, m[1], pkgOf(file));
}

 
 
 
const INTENTIONAL_EXTENSION_POINTS = new Set(["shell.overlay", "notifications", "details"]);

 









const REFERENCE_ONLY_SLOTS = new Set(["modules.marketplace", "modules.marketplace.item"]);

 







const DEPRECATED_SLOTS = new Set(["home.page"]);

const names = [...new Set([...declared.keys(), ...registered.keys(), ...consumed.keys()])].sort();

 











function hasBuiltinDefault(name) {
  return (consumed.get(name)?.size ?? 0) > 0;
}

function statusOf(name) {
  const hasReg = (registered.get(name)?.size ?? 0) > 0;
  const hasCons = (consumed.get(name)?.size ?? 0) > 0;
  if (hasReg && hasCons) return "ok";
  if (!hasReg) {
    return INTENTIONAL_EXTENSION_POINTS.has(name) ||
      REFERENCE_ONLY_SLOTS.has(name) ||
      DEPRECATED_SLOTS.has(name) ||
      hasBuiltinDefault(name)
      ? "ext-default"
      : "no-impl";
  }
  return INTENTIONAL_EXTENSION_POINTS.has(name) ? "ext" : "dead";
}

 





function reasonOf(name, status) {
  if (REFERENCE_ONLY_SLOTS.has(name)) return "参考实现:声明包只导出组件,apply() 有意 no-op";
  if (DEPRECATED_SLOTS.has(name)) return "已废弃:仅为兼容旧插件的类型引用保留,不要再接线";
  if (INTENTIONAL_EXTENSION_POINTS.has(name)) {
    return "有意扩展点:留给本产品外壳之外的装配方(第三方外壳/插件可整块接管)";
  }
  if (status === "ext-default") return "内置即默认:消费方自带 fallback,插件注册同名单例槽即整体替换";
  return "";
}

const rows = names.map((name) => {
  const regs = [...(registered.get(name) ?? [])];
  const cons = [...(consumed.get(name) ?? [])];
  const abs = [...(declared.get(name) ?? [])];
  const entry = meta.get(name) ?? {};
  const status = statusOf(name);
  return {
    name,
    kind: entry.kind ?? entry.regKind ?? "—",
    scope: entry.scope ?? entry.regScope ?? "—",
    status,
    reason: reasonOf(name, status),
    declaredBy: [...new Set(abs.map(pkgOf))],
    declaredIn: abs.map((f) => f.replace(ROOT + "/", "")),
    registeredBy: regs,
    consumedBy: cons,
  };
});

const countBy = (list, status) => list.filter((r) => r.status === status).length;
const STATUS_BADGE = { ok: "✅ ok", ext: "🔌 ext", "ext-default": "🔌 ext-default", dead: "💀 dead", "no-impl": "⚠️ no-impl" };

 
function rendererBus() {
  const kinds = RENDERER_KINDS.map((name) => ({
    name,
    consumers: [...(rendererKindConsumers.get(name) ?? [])].sort(),
  }));
  return {
    kinds,
    unusedKinds: kinds.filter((k) => k.consumers.length === 0).map((k) => k.name),
    slots: [...rendererSlotConsumers.keys()].sort().map((name) => ({
      name,
      consumers: [...(rendererSlotConsumers.get(name) ?? [])].sort(),
    })),
  };
}

 




function renderMarkdownBlock(list) {
  const dead = list.filter((r) => r.status === "dead");
  const noImpl = list.filter((r) => r.status === "no-impl");
  const ext = list.filter((r) => r.status === "ext" || r.status === "ext-default");
  const ok = list.length - dead.length - noImpl.length - ext.length;
  const lines = [];
  lines.push("<!-- BEGIN GENERATED: extension-points -->");
  lines.push("");
  lines.push("> 本区块由 `node scripts/ui-slot-audit.mjs --md` 生成,**请勿手改**。");
  lines.push("> 新增/删除槽位后重跑该命令;CI 由 `src/ninide/workbench/ui/ninide-ui-runtime/src/__tests__/extension-points.test.ts` 校验新鲜度。");
  lines.push("");
  lines.push("### SlotCore 槽位总表");
  lines.push("");
  lines.push(
    `**共 ${list.length} 个槽位** — \`ok=${ok}\` · \`ext=${ext.length}\` · \`dead=${dead.length}\` · \`no-impl=${noImpl.length}\``,
  );
  lines.push("");
  lines.push("| Slot | Kind | Scope | 状态 | 声明于 | 注册方 | 消费方 |");
  lines.push("|---|---|---|---|---|---|---|");
  for (const r of list) {
    const cell = (v) => (v && v.length ? v.join(", ") : "—");
    lines.push(
      `| \`${r.name}\` | \`${r.kind}\` | \`${r.scope}\` | ${STATUS_BADGE[r.status] ?? r.status} | ${cell(r.declaredBy)} | ${cell(r.registeredBy)} | ${cell(r.consumedBy)} |`,
    );
  }
  lines.push("");
  lines.push("**状态含义**");
  lines.push("");
  lines.push("- `ok` — 有人注册、有人消费,插件注册同名单例槽即可替换。");
  lines.push("- `ext` / `ext-default` — 零注册是设计如此:前者留给本产品外壳之外的装配方,后者消费方自带内置 fallback。");
  lines.push("- `dead` — 有人注册但无人消费(能力不可见,属于 bug)。");
  lines.push("- `no-impl` — 有人消费但无人注册(插件替换收益为 0,属于接线缺口)。");
   
   
  const notes = new Map();
  for (const r of list) {
    if (r.status === "ok" || !r.reason) continue;
    if (!notes.has(r.reason)) notes.set(r.reason, []);
    notes.get(r.reason).push(r.name);
  }
  if (notes.size) {
    lines.push("");
    lines.push("**非 ok 槽位的判据**");
    lines.push("");
    for (const [reason, names] of notes) {
      lines.push(`- ${reason} — ${names.map((n) => `\`${n}\``).join(", ")}`);
    }
  }
  const bus = rendererBus();
  lines.push("");
  lines.push("### 渲染端贡献总线(第二条总线,与 SlotCore 并列)");
  lines.push("");
  lines.push("由 `@ninide/renderer-host` 的 `RendererContributionRegistry` 承载:插件以");
  lines.push("`{ kind, id, payload }` 注册,宿主按 `kind` 渲染。`kind` 是封闭联合,下面按代码核对");
  lines.push(`**声明 ${bus.kinds.length} 个 / 被消费 ${bus.kinds.length - bus.unusedKinds.length} 个**。`);
  lines.push("");
  lines.push("| Kind | 消费点 |");
  lines.push("|---|---|");
  for (const k of bus.kinds) {
    lines.push(`| \`${k.name}\` | ${k.consumers.length ? k.consumers.join(", ") : "⚠️ 无人消费"} |`);
  }
  lines.push("");
  lines.push(`**renderer 字符串槽(${bus.slots.length} 个)** —— 走 Cordis \`slots\` 服务,名字由插件自由起,`);
  lines.push("没有 SlotMap 契约;列在这里是为了让插件作者知道宿主**会**在哪些位置把它们渲染出来。");
  lines.push("");
  lines.push("| Slot | 消费点 |");
  lines.push("|---|---|");
  for (const s of bus.slots) {
    lines.push(`| \`${s.name}\` | ${s.consumers.length ? s.consumers.join(", ") : "—"} |`);
  }
  lines.push("");
  lines.push("<!-- END GENERATED: extension-points -->");
  return lines.join("\n");
}

if (process.argv.includes("--json")) {
  console.log(JSON.stringify(rows, null, 2));
} else if (process.argv.includes("--json-renderer")) {
  console.log(JSON.stringify(rendererBus(), null, 2));
} else if (process.argv.includes("--md")) {
  console.log(renderMarkdownBlock(rows));
} else {
  const pad = (s, n) => String(s).padEnd(n);
  console.log(pad("slot", 30), pad("status", 8), pad("registered by", 34), "consumed by");
  console.log("-".repeat(110));
  for (const r of rows) {
    const icon =
      r.status === "ok"
        ? "✅"
        : r.status === "dead"
          ? "💀"
          : r.status === "ext" || r.status === "ext-default"
            ? "🔌"
            : "⚠️ ";
    console.log(
      pad(r.name, 30),
      pad(icon + " " + r.status, 8),
      pad(r.registeredBy.join(",") || "-", 34),
      r.consumedBy.join(",") || "-",
    );
  }
  const dead = rows.filter((r) => r.status === "dead");
  const ext = rows.filter((r) => r.status === "ext" || r.status === "ext-default");
  const noImpl = rows.filter((r) => r.status === "no-impl");
  console.log("-".repeat(110));
  console.log(
    `总共 ${rows.length} 个槽位; ok=${rows.length - dead.length - noImpl.length - ext.length} dead=${dead.length} ext=${ext.length} no-impl=${noImpl.length}`,
  );
  if (noImpl.length > 0) {
    console.log(
      `no-impl(消费方靠 fallback 活着,插件替换收益为 0): ${noImpl.map((r) => r.name).join(", ")}`,
    );
  }
  if (dead.length > 0) {
    console.log(`dead(注册了但零消费,能力不可见): ${dead.map((r) => r.name).join(", ")}`);
  }
}
