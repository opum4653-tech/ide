 





























import { resolve } from "node:path";
import { defineConfig } from "electron-vite";
import react from "@vitejs/plugin-react";
import tsconfigPaths from "vite-tsconfig-paths";

 
 
 
 
const repoRoot = import.meta.dirname;

type CodeSplittingGroup = {
  name: string;
  test: RegExp | ((id: string) => boolean);
  priority: number;
};

function makeManualChunks({ groups }: { groups: CodeSplittingGroup[] }) {
  const prioritizedGroups = [...groups].sort((a, b) => b.priority - a.priority);
  return (id: string): string | undefined => {
    const group = prioritizedGroups.find(({ test }) =>
      test instanceof RegExp ? test.test(id) : test(id),
    );
    return group?.name;
  };
}

 
 
 
 
 
 
 
 
 


 
 
 
import ts from "typescript";
function loadTsconfigAliases(repoRoot: string): Record<string, string> {
  const tsconfigPath = resolve(repoRoot, "tsconfig.json");
  const parsed = ts.getParsedCommandLineOfConfigFile(tsconfigPath, {}, {
    ...ts.sys,
    onUnRecoverableConfigFileDiagnostic: (diagnostic) => {
      throw new Error(
        "Failed to parse " +
          tsconfigPath +
          ": " +
          ts.flattenDiagnosticMessageText(diagnostic.messageText, "\n"),
      );
    },
  });
  if (!parsed) throw new Error("Failed to resolve TypeScript config: " + tsconfigPath);
  if (parsed.errors.length > 0) {
    throw new Error(
      "Failed to resolve TypeScript config: " +
        ts.formatDiagnosticsWithColorAndContext(parsed.errors, {
          getCurrentDirectory: ts.sys.getCurrentDirectory,
          getCanonicalFileName: (fileName) => fileName,
          getNewLine: () => ts.sys.newLine,
        }),
    );
  }
  const paths = parsed.options.paths ?? {};
  const pathsBase =
    typeof parsed.options.pathsBasePath === "string" && parsed.options.pathsBasePath.length > 0
      ? parsed.options.pathsBasePath
      : repoRoot;
  const out: Record<string, string> = {};
  for (const [alias, targets] of Object.entries(paths)) {
    if (!Array.isArray(targets) || targets.length === 0) continue;
     
    const a = alias.replace(/\/?\*$/, "");
    const t = String(targets[0]).replace(/\/?\*$/, "");
    out[a] = t.startsWith(".") ? resolve(pathsBase, t) : t;
  }
  return out;
}
const tsconfigAliases = loadTsconfigAliases(repoRoot);

const workspacePackageAliases = Object.entries(tsconfigAliases).map(([find, replacement]) => ({ find, replacement }));   

 
 
const buildUiRendererAliases = (_repoRoot: string): Array<{ find: string; replacement: string }> => [];
const uiRendererAliases = buildUiRendererAliases(repoRoot);

 
 
 
const rendererOnlyAliases: Array<{ find: string; replacement: string }> = [
   
  { find: "@", replacement: resolve(repoRoot, "src/ninide/workbench/browser") },
];

 
 
 
 
 
 

 























 
 
 
 
 
 
 
 
 
 
 
 
function buildNinIDEExternalPatch(): string {
  return [
    "function __ninideFac(){this._listeners=[];}",
    "__ninideFac.defaultMaxListeners=10;",
    "__ninideFac.prototype.on=function(){return this;};",
    "__ninideFac.prototype.once=function(){return this;};",
    "__ninideFac.prototype.off=function(){return this;};",
    "__ninideFac.prototype.emit=function(){return false;};",
    "__ninideFac.prototype.removeAllListeners=function(){return this;};",
    "__ninideFac.prototype.setMaxListeners=function(){return this;};",
    "__ninideFac.prototype.getMaxListeners=function(){return 10;};",
    "__ninideFac.prototype.listenerCount=function(){return 0;};",
     
     
    "__ninideFac.EventEmitter=__ninideFac;",
    "__ninideFac.fileURLToPath=function(){return '';};",
    "__ninideFac.pathToFileURL=function(p){return new URL('file://'+(p||''));};",
    "__ninideFac.createRequire=function(){return function(id){if(id==='node:events')return __ninideFac;return undefined;};};",
    "__ninideFac.dirname=function(p){return '/';};",
    "__ninideFac.basename=function(p){return '';};",
    "__ninideFac.extname=function(p){return '';};",
    "__ninideFac.join=function(){return '/';};",
    "__ninideFac.resolve=function(){return '/';};",
    "__ninideFac.isAbsolute=function(){return true;};",
    "__ninideFac.homedir=function(){return '/';};",
     
     
    "__ninideFac.Buffer=function(){return [];};",
    "__ninideFac.Buffer.from=function(){return [];};",
    "__ninideFac.Buffer.alloc=function(){return [];};",
    "__ninideFac.Buffer.allocUnsafe=function(){return [];};",
    "__ninideFac.Buffer.allocUnsafeSlow=function(){return [];};",
    "__ninideFac.isBuffer=function(){return false;};",
    "__ninideFac.isAscii=function(){return true;};",
     
     
     
    "__ninideFac.deprecate=function(fn){return function(){return fn.apply(this,arguments);};};",
    "__ninideFac.format=function(){return '';};",
    "__ninideFac.inspect=function(){return '';};",
    "__ninideFac.debuglog=function(){return function(){};};",
    "__ninideFac.isDeepStrictEqual=function(){return false;};",
     
     
    "__ninideFac.isatty=function(){return false;};",
    "__ninideFac.setRawMode=function(){};",
     
     
    "__ninideFac.channel=function(name){return{name:name,subscribe:function(){return function(){};},publish:function(){},unsubscribe:function(){}};};",
    "__ninideFac.hasSubscribers=function(){return false;};",
    "__ninideFac.subscribe=function(){return function(){};};",
    "__ninideFac.unsubscribe=function(){};",
     
     
     
     
     
     
     
     
     
    "__ninideFac.constants={};",
    "__ninideFac.Http2ServerRequest=function(){};",
    "__ninideFac.Http2ServerResponse=function(){};",
    "__ninideFac.createServer=function(){return{on:function(){},listen:function(){}};};",
    "__ninideFac.createSecureServer=function(){return{on:function(){},listen:function(){}};};",
    "__ninideFac.connect=function(){return{on:function(){},end:function(){},destroy:function(){}};};",
    "__ninideFac.constants={};",
     
     
     
     
     
     
     
     
     
    "var __ninideCryptoHashes=['sha256','sha384','sha512','sha1','md5','sha224','sha3-256','sha3-384','sha3-512'];",
    "function __ninideHash(){this._buf=[];}",
    "__ninideHash.prototype.update=function(d){return this;};",
    "__ninideHash.prototype.digest=function(){return {};};",
    "__ninideHash.prototype.copy=function(){return new __ninideHash();};",
    "__ninideFac.getHashes=function(){return __ninideCryptoHashes.slice();};",
     
     
     
     
    "__ninideFac.markAsUncloneable=function(){};",
    "__ninideFac.isMarkedAsUncloneable=function(){return false;};",
    "__ninideFac.isClonable=function(){return true;};",
    "__ninideFac.getCiphers=function(){return [];};",
    "__ninideFac.getCurves=function(){return [];};",
    "__ninideFac.createHash=function(){return new __ninideHash();};",
    "__ninideFac.createHmac=function(){return new __ninideHash();};",
    "__ninideFac.randomBytes=function(){return new Uint8Array(0);};",
    "__ninideFac.randomUUID=function(){return '00000000-0000-0000-0000-000000000000';};",
    "__ninideFac.constants={};",
     
     
     
     
     
     
     
     
     
    "function __ninideAsyncResource(){this._id=0;}",
    "__ninideAsyncResource.prototype.runInAsyncScope=function(fn){if(typeof fn==='function')fn();};",
    "__ninideAsyncResource.prototype.emitDestroy=function(){};",
    "__ninideAsyncResource.prototype.asyncId=function(){return 0;};",
    "__ninideAsyncResource.prototype.triggerAsyncId=function(){return 0;};",
    "__ninideAsyncResource.prototype.bind=function(fn){return fn;};",
    "__ninideAsyncResource.prototype[Symbol.toStringTag]='AsyncResource';",
    "__ninideFac.AsyncResource=__ninideAsyncResource;",
    "__ninideFac.createHook=function(){return{};};",
    "__ninideFac.executionAsyncId=function(){return 0;};",
    "__ninideFac.executionAsyncResource=function(){return{kAsyncId:0};};",
    "__ninideFac.triggerAsyncId=function(){return 0;};",
     
     
     
     
     
     
     
     
     
     
     
    "function __ninideNoopStream(){}",
    "function __ninideReadable(){this._listeners=[];this._state={};}",
    "__ninideReadable.prototype.on=function(){return this;};",
    "__ninideReadable.prototype.once=function(){return this;};",
    "__ninideReadable.prototype.off=function(){return this;};",
    "__ninideReadable.prototype.emit=function(){return false;};",
    "__ninideReadable.prototype.pipe=function(){return this;};",
    "__ninideReadable.prototype.unpipe=function(){return this;};",
    "__ninideReadable.prototype.read=function(){return null;};",
    "__ninideReadable.prototype.pause=function(){return this;};",
    "__ninideReadable.prototype.resume=function(){return this;};",
    "__ninideReadable.prototype.destroy=function(){return this;};",
    "__ninideReadable.prototype.pause=function(){return this;};",
    "__ninideReadable.prototype.isPaused=function(){return false;};",
    "__ninideReadable.prototype.setEncoding=function(){return this;};",
    "__ninideReadable.prototype.unshift=function(){return undefined;};",
    "__ninideReadable.prototype.wrap=function(){return this;};",
    "__ninideReadable.prototype[Symbol.toStringTag]='Readable';",
    "function __ninideWritable(){this._listeners=[];this._state={};}",
    "__ninideWritable.prototype.on=function(){return this;};",
    "__ninideWritable.prototype.once=function(){return this;};",
    "__ninideWritable.prototype.off=function(){return this;};",
    "__ninideWritable.prototype.emit=function(){return false;};",
    "__ninideWritable.prototype.write=function(cb){if(typeof cb==='function')cb();return true;};",
    "__ninideWritable.prototype.end=function(cb){if(typeof cb==='function')cb();return this;};",
    "__ninideWritable.prototype.destroy=function(){return this;};",
    "__ninideWritable.prototype.cork=function(cb){if(typeof cb==='function')cb();return undefined;};",
    "__ninideWritable.prototype.uncork=function(){return undefined;};",
    "__ninideWritable.prototype.setDefaultEncoding=function(){return this;};",
    "__ninideWritable.prototype[Symbol.toStringTag]='Writable';",
    "function __ninideDuplex(){}",
    "__ninideDuplex.prototype=Object.create(__ninideReadable.prototype);",
    "var __ninideTransform=__ninideDuplex;",
    "var __ninidePassThrough=__ninideDuplex;",
    "__ninideFac.Readable=__ninideReadable;",
    "__ninideFac.Writable=__ninideWritable;",
    "__ninideFac.Duplex=__ninideDuplex;",
    "__ninideFac.Transform=__ninideTransform;",
    "__ninideFac.PassThrough=__ninidePassThrough;",
    "__ninideFac.Stream=__ninideReadable;",
    "__ninideFac.pipeline=function(){return Promise.resolve();};",
    "__ninideFac.finished=function(){return Promise.resolve();};",
    "__ninideFac.addAbortListener=function(){return function(){};};",
    "__ninideFac.removeAbortListener=function(){};",
    "__ninideFac.getDefaultHighWaterMark=function(){return 65536;};",
    "__ninideFac.setDefaultHighWaterMark=function(){};",
    "__ninideFac.isDisturbed=function(){return false;};",
    "__ninideFac.isReadable=function(){return true;};",
    "__ninideFac.isWritable=function(){return true;};",
    "__ninideFac.isDuplex=function(){return false;};",
    "__ninideFac.isTransform=function(){return false;};",
    "__ninideFac.isReadableNodeStream=function(){return false;};",
    "__ninideFac.isWritableNodeStream=function(){return false;};",
    "__ninideFac.constants={};",
    "__ninideFac.platform=function(){return 'darwin';};",
    "__ninideFac.cpus=function(){return [];};",
     
     
     
     
     
     
    "var __noopFs=function(){return function(){return '{}';};};",
    "var __noopFsSync=function(){return function(){return false;};};",
    "__ninideFac.readFileSync=__noopFs();",
    "__ninideFac.readFile=__noopFs();",
    "__ninideFac.writeFileSync=__noopFsSync();",
    "__ninideFac.writeFile=__noopFsSync();",
    "__ninideFac.existsSync=__noopFsSync();",
    "__ninideFac.statSync=__noopFsSync();",
    "__ninideFac.readdirSync=__noopFsSync();",
    "__ninideFac.mkdirSync=__noopFsSync();",
    "__ninideFac.openSync=__noopFsSync();",
    "__ninideFac.closeSync=__noopFsSync();",
    "__ninideFac.promises={readFile:__noopFs(),writeFile:__noopFsSync(),stat:__noopFsSync(),mkdir:__noopFsSync(),readdir:__noopFsSync(),cp:__noopFsSync(),rm:__noopFsSync(),rename:__noopFsSync(),realpath:__noopFs(),access:__noopFsSync()};",
     
     
     
    "__ninideFac.execFile=__noopFs();",
    "__ninideFac.exec=__noopFs();",
    "__ninideFac.spawn=__noopFs();",
     
    "__ninideFac.promisify=function(fn){if(typeof fn!=='function')return fn;return function(){return Promise.resolve(undefined);};};",
    "__ninideFac.types={isUint8Array:function(){return false;},isDate:function(){return false;}};",
    "if(typeof process!=='undefined'){if(typeof process.getMaxListeners!=='function'){process.getMaxListeners=function(){return 0;};process.setMaxListeners=function(){};}process.versions={};process.features={};process.argv=[];process.execPath='/';process.exit=function(){};process.getBuiltinModule=function(){return undefined;};process.version='v0.0.0';process.platform='darwin';if(!process.stderr){process.stderr={fd:1,write:function(){},_handle:{}};}if(!process.stdout){process.stdout={fd:1,write:function(){},_handle:{}};}process.stderr.fd=process.stderr.fd||1;}",
     
     
     
     
     
     
     
     
    "var __ninideExports = Object.assign({default: __ninideFac, EventEmitter: __ninideFac}, __ninideFac);",
    "export default __ninideExports;",
  ].join("");
}

 







function buildNinIDEDepsPatch(): string {
  return buildNinIDEExternalPatch().replace(/export default __ninideExports;/, "");
}

 








function cspDevRelax() {
  return {
    name: "ninide:csp-dev-relax",
    transformIndexHtml(html: string, ctx: { server?: unknown }) {
      if (!ctx?.server) return html;
      return html.replace(
        /(<meta[^>]*http-equiv="Content-Security-Policy"[^>]*content=")([^"]*)(")/,
        (_m, head: string, content: string, tail: string) =>
          `${head}${content.replace("script-src 'self' file:", "script-src 'self' file: 'unsafe-inline'")} ${tail}`,
      );
    },
  } as const;
}

function nodeExternalPatch() {
  const patchBody = buildNinIDEExternalPatch();
   
   
  const depsPatchBody = buildNinIDEDepsPatch();
  return {
    name: "ninide:renderer-node-external-patch",
    enforce: "pre",
    load(id: string): { code: string; map: null } | null | undefined {
       
       
       
       
       
       
       
       
      if (id.startsWith("browser-external:") || id.startsWith("__vite-browser-external:")) {
        return { code: buildNinIDEExternalPatch(), map: null };
      }
      return null;
    },
    renderChunk(code: string, _chunk: unknown): { code: string; map: null } | null | undefined {
       
       
       
       
       
       
       
       
       
       
       
       
       
      return undefined;
    },
    transform(code: string, id: string): null | { code: string; map: null } | undefined {
       
      if (id.includes("__vite-browser-external")) {
        return { code: patchBody, map: null };
      }
       
       
       
       
       
       
       
       
      if (
        id.includes(".vite/deps/") &&
        code.includes("Object.create(new Proxy({}, { get(_, key) {")
      ) {
        const replaced = code.replace(
          /module\.exports\s*=\s*Object\.create\(new Proxy\(\{\},\s*\{\s*get\(_, key\)\s*\{[\s\S]*?\}\s*\}\)\)/g,
          "module.exports=__ninideFac",
        );
        if (replaced !== code) {
          return { code: depsPatchBody + ";\n" + replaced, map: null };
        }
      }
      return undefined;
    },
  } as const;
}


export default defineConfig({
   
   
   
   
   
   
  main: {
    plugins: [tsconfigPaths()],
    build: {
      outDir: "dist/main",
      lib: {
        entry: { index: resolve(repoRoot, "src/main.ts") },
        fileName: "index",
        formats: ["es"],
      },
       
       
       
       
      rollupOptions: {
         
         
         
         
         
        external: [
          "electron",
          "node-pty",
          "@vscode/ripgrep",
          /^node:/,
          /^@earendil-works\/pi-/,
           
           
           
           
          "pino",
          "pino-roll",
          "pino-pretty",
        ],
        output: {
           
           
           
           
           
           
           
           
           
           
           
           
           
           
           
          manualChunks: makeManualChunks({
            groups: [
              {
                name: "capability-email",
                test: /packages\/capability\/ninide-email\/src\//,
                priority: 30,
              },
              {
                name: "capability-calendar",
                test: /packages\/capability\/ninide-calendar\/src\//,
                priority: 30,
              },
              {
                name: "capability-mcp-client",
                test: /packages\/capability\/ninide-mcp-client\/src\//,
                priority: 30,
              },
              {
                name: "capability-authorization",
                test: /packages\/capability\/ninide-authorization\/src\//,
                priority: 30,
              },
              {
                name: "collaboration-coordinator",
                test: /packages\/collaboration\/ninide-coordinator\/src\//,
                priority: 30,
              },
              {
                name: "collaboration-policy",
                test: /packages\/collaboration\/ninide-policy\/src\//,
                priority: 30,
              },
              {
                name: "collaboration-task",
                test: /packages\/collaboration\/ninide-task\/src\//,
                priority: 30,
              },
              {
                name: "collaboration-evidence",
                test: /packages\/collaboration\/ninide-evidence\/src\//,
                priority: 30,
              },
              {
                name: "collaboration-room",
                test: /packages\/collaboration\/ninide-room\/src\//,
                priority: 30,
              },
              {
                name: "collaboration-inbox",
                test: /packages\/collaboration\/ninide-inbox\/src\//,
                priority: 30,
              },
              {
                name: "collaboration-network",
                test: /packages\/collaboration\/ninide-network\/src\//,
                priority: 30,
              },
              {
                name: "auth-casdoor",
                test: /packages\/auth\/ninide-casdoor\/src\//,
                priority: 30,
              },
              {
                name: "auth-permission",
                test: /packages\/auth\/ninide-permission\/src\//,
                priority: 30,
              },
              {
                name: "fs-fs-local",
                test: /packages\/fs\/ninide-fs-local\/src\//,
                priority: 30,
              },
              {
                name: "team-team",
                test: /packages\/team\/ninide-team\/src\//,
                priority: 30,
              },
              {
                name: "logging-main",
                test: /packages\/core\/ninide-logging-main\/src\//,
                priority: 30,
              },
              {
                name: "dsh-core",
                test: /packages\/runtime\/ninide-dsh-core\/src\//,
                priority: 30,
              },
              {
                name: "plugin-host",
                test: /packages\/runtime\/ninide-plugin-host\/src\//,
                priority: 30,
              },
              {
                name: "bundle-base",
                test: /packages\/bundle\/ninide-base\/src\//,
                priority: 30,
              },
              {
                name: "pi-bridge",
                test: /electron\/main\/agent\/pi-bridge\//,
                priority: 30,
              },
              {
                name: "storage",
                test: /packages\/runtime\/ninide-storage\/src\//,
                priority: 30,
              },
            ],
          }),
        },
      },
    },
  },

   
   
   
   
   
  preload: {
    plugins: [tsconfigPaths()],
    build: {
      outDir: "dist/preload",
      lib: {
        entry: resolve(repoRoot, "src/ninide/code/electronPreload/index.ts"),
        formats: ["cjs"],
      },
      rollupOptions: {
        external: [
          "electron",
          /^node:/,
        ],
      },
    },
  },

   
   
   
   
   
   
  renderer: {
    root: resolve(repoRoot, "src/ninide/code/electronBrowser"),
    publicDir: resolve(repoRoot, "resources/static"),
    base: "./",
    build: {
      outDir: resolve(repoRoot, "dist/renderer"),
       
       
      minify: process.env.OB_NO_MINIFY ? false : undefined,
      sourcemap: process.env.OB_SOURCEMAP ? true : undefined,
       
       
       
       
       
       
       
       
       
       
       
       
      modulePreload: {
        polyfill: false,
        resolveDependencies: (_filename, deps, _context) => {
           
           
           
           
          const skip = ["markdown", "katex", "mermaid", "cytoscape", "cynefin"];
          return deps.filter((dep) => !skip.some((name) => dep.includes(`/${name}-`) || dep.includes(`/${name}.`)));
        },
      },
       
       
       
       
       
      rollupOptions: {
        input: resolve(repoRoot, "src/ninide/code/electronBrowser/workbench.html"),
        treeshake: {
          moduleSideEffects: (id: string) => {
            if (id.replace(/\\/g, "/").includes("monaco-editor")) return true;
            if (id.endsWith("/main.tsx")) return true;
            if (id.endsWith("/electronPreload/index.ts")) return true;
            if (id.endsWith("/workbench.html")) return true;
            if (id.endsWith("/client.tsx") || id.endsWith("/client.ts")) return true;
            if (id.endsWith("/invariant.ts") || id.endsWith("/invariant.tsx")) return true;
            if (/\.(css|scss|sass|less)$/.test(id)) return true;
            return false;
          },
          propertyReadSideEffects: false,
        },
        output: {
           
           
           
           
           
           
          manualChunks: makeManualChunks({
            groups: [
              {
                name: "react-vendor",
                test: /commonjsHelpers|node_modules[\\/](react|react-dom|scheduler)[\\/]/,
                priority: 50,
              },
              {
                 
                 
                 
                 
                 
                 
                 
                 
                 
                 
                name: "host-shared-utils",
                test: /\/workbench\/browser\/lib\/(notify|billing|audit)\/|workbench\/contrib\/platform\/src\/(billing|notify|audit)\/|workbench\/contrib\/agentRpc\/src\/navigation\/|workbench\/contrib\/experts\/src\/(shared|data)\/|tanstack[\/+]react-virtual/,
                priority: 40,
              },
              {
                 
                 
                 
                name: "lucide-icons",
                test: (id: string) => /node_modules[\/]lucide-react[\/]/.test(id),
                priority: 30,
              },
              {
                name: "markdown",
                test: (id: string) =>
                  /node_modules\/(react-markdown|remark-gfm|remark-breaks|remark-math|rehype-highlight|rehype-sanitize|lowlight)(\/|$)/.test(id),
                priority: 30,
              },
              {
                name: "katex",
                test: (id: string) =>
                  /node_modules\/(katex|rehype-katex)(\/|$)/.test(id),
                priority: 30,
              },
              {
                name: "mermaid",
                test: (id: string) => /node_modules\/mermaid(\/|$)/.test(id),
                priority: 30,
              },
            ],
          }),
        },
      },
    },
    resolve: {
      alias: rendererOnlyAliases,
    },
     
     
     
     
     
     
     
    plugins: [tsconfigPaths(), react(), nodeExternalPatch(), cspDevRelax()],
     
     
     
     
     
     
     
     
     
     
     
     
     
     
    optimizeDeps: {
      include: [
        "react",
        "react-dom",
        "react-dom/client",
        "react-router-dom",
        "zustand",
        "react-markdown",
        "remark-gfm",
        "remark-breaks",
        "remark-math",
        "rehype-highlight",
        "rehype-katex",
        "rehype-sanitize",
        "lowlight",
        "highlight.js",
        "katex",
        "mermaid",
        "lucide-react",
        "grok-mermaid",
        "diff",
      ],
      exclude: [
         
         
         
         
         
         
         
         
        "@ninide/electron-api",
        "@ninide/*",
        "@earendil-works/*",
         
         
      ],
    },
  },
});
