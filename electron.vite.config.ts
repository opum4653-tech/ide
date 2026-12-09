 





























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
   
  { find: "@", replacement: resolve(repoRoot, "src/app/workbench/browser") },
];

 
 
 
 
 
 

 























 
 
 
 
 
 
 
 
 
 
 
 
function buildAppExternalPatch(): string {
  return [
    "function __appFac(){this._listeners=[];}",
    "__appFac.defaultMaxListeners=10;",
    "__appFac.prototype.on=function(){return this;};",
    "__appFac.prototype.once=function(){return this;};",
    "__appFac.prototype.off=function(){return this;};",
    "__appFac.prototype.emit=function(){return false;};",
    "__appFac.prototype.removeAllListeners=function(){return this;};",
    "__appFac.prototype.setMaxListeners=function(){return this;};",
    "__appFac.prototype.getMaxListeners=function(){return 10;};",
    "__appFac.prototype.listenerCount=function(){return 0;};",
     
     
    "__appFac.EventEmitter=__appFac;",
    "__appFac.fileURLToPath=function(){return '';};",
    "__appFac.pathToFileURL=function(p){return new URL('file://'+(p||''));};",
    "__appFac.createRequire=function(){return function(id){if(id==='node:events')return __appFac;return undefined;};};",
    "__appFac.dirname=function(p){return '/';};",
    "__appFac.basename=function(p){return '';};",
    "__appFac.extname=function(p){return '';};",
    "__appFac.join=function(){return '/';};",
    "__appFac.resolve=function(){return '/';};",
    "__appFac.isAbsolute=function(){return true;};",
    "__appFac.homedir=function(){return '/';};",
     
     
    "__appFac.Buffer=function(){return [];};",
    "__appFac.Buffer.from=function(){return [];};",
    "__appFac.Buffer.alloc=function(){return [];};",
    "__appFac.Buffer.allocUnsafe=function(){return [];};",
    "__appFac.Buffer.allocUnsafeSlow=function(){return [];};",
    "__appFac.isBuffer=function(){return false;};",
    "__appFac.isAscii=function(){return true;};",
     
     
     
    "__appFac.deprecate=function(fn){return function(){return fn.apply(this,arguments);};};",
    "__appFac.format=function(){return '';};",
    "__appFac.inspect=function(){return '';};",
    "__appFac.debuglog=function(){return function(){};};",
    "__appFac.isDeepStrictEqual=function(){return false;};",
     
     
    "__appFac.isatty=function(){return false;};",
    "__appFac.setRawMode=function(){};",
     
     
    "__appFac.channel=function(name){return{name:name,subscribe:function(){return function(){};},publish:function(){},unsubscribe:function(){}};};",
    "__appFac.hasSubscribers=function(){return false;};",
    "__appFac.subscribe=function(){return function(){};};",
    "__appFac.unsubscribe=function(){};",
     
     
     
     
     
     
     
     
     
    "__appFac.constants={};",
    "__appFac.Http2ServerRequest=function(){};",
    "__appFac.Http2ServerResponse=function(){};",
    "__appFac.createServer=function(){return{on:function(){},listen:function(){}};};",
    "__appFac.createSecureServer=function(){return{on:function(){},listen:function(){}};};",
    "__appFac.connect=function(){return{on:function(){},end:function(){},destroy:function(){}};};",
    "__appFac.constants={};",
     
     
     
     
     
     
     
     
     
    "var __appCryptoHashes=['sha256','sha384','sha512','sha1','md5','sha224','sha3-256','sha3-384','sha3-512'];",
    "function __appHash(){this._buf=[];}",
    "__appHash.prototype.update=function(d){return this;};",
    "__appHash.prototype.digest=function(){return {};};",
    "__appHash.prototype.copy=function(){return new __appHash();};",
    "__appFac.getHashes=function(){return __appCryptoHashes.slice();};",
     
     
     
     
    "__appFac.markAsUncloneable=function(){};",
    "__appFac.isMarkedAsUncloneable=function(){return false;};",
    "__appFac.isClonable=function(){return true;};",
    "__appFac.getCiphers=function(){return [];};",
    "__appFac.getCurves=function(){return [];};",
    "__appFac.createHash=function(){return new __appHash();};",
    "__appFac.createHmac=function(){return new __appHash();};",
    "__appFac.randomBytes=function(){return new Uint8Array(0);};",
    "__appFac.randomUUID=function(){return '00000000-0000-0000-0000-000000000000';};",
    "__appFac.constants={};",
     
     
     
     
     
     
     
     
     
    "function __appAsyncResource(){this._id=0;}",
    "__appAsyncResource.prototype.runInAsyncScope=function(fn){if(typeof fn==='function')fn();};",
    "__appAsyncResource.prototype.emitDestroy=function(){};",
    "__appAsyncResource.prototype.asyncId=function(){return 0;};",
    "__appAsyncResource.prototype.triggerAsyncId=function(){return 0;};",
    "__appAsyncResource.prototype.bind=function(fn){return fn;};",
    "__appAsyncResource.prototype[Symbol.toStringTag]='AsyncResource';",
    "__appFac.AsyncResource=__appAsyncResource;",
    "__appFac.createHook=function(){return{};};",
    "__appFac.executionAsyncId=function(){return 0;};",
    "__appFac.executionAsyncResource=function(){return{kAsyncId:0};};",
    "__appFac.triggerAsyncId=function(){return 0;};",
     
     
     
     
     
     
     
     
     
     
     
    "function __appNoopStream(){}",
    "function __appReadable(){this._listeners=[];this._state={};}",
    "__appReadable.prototype.on=function(){return this;};",
    "__appReadable.prototype.once=function(){return this;};",
    "__appReadable.prototype.off=function(){return this;};",
    "__appReadable.prototype.emit=function(){return false;};",
    "__appReadable.prototype.pipe=function(){return this;};",
    "__appReadable.prototype.unpipe=function(){return this;};",
    "__appReadable.prototype.read=function(){return null;};",
    "__appReadable.prototype.pause=function(){return this;};",
    "__appReadable.prototype.resume=function(){return this;};",
    "__appReadable.prototype.destroy=function(){return this;};",
    "__appReadable.prototype.pause=function(){return this;};",
    "__appReadable.prototype.isPaused=function(){return false;};",
    "__appReadable.prototype.setEncoding=function(){return this;};",
    "__appReadable.prototype.unshift=function(){return undefined;};",
    "__appReadable.prototype.wrap=function(){return this;};",
    "__appReadable.prototype[Symbol.toStringTag]='Readable';",
    "function __appWritable(){this._listeners=[];this._state={};}",
    "__appWritable.prototype.on=function(){return this;};",
    "__appWritable.prototype.once=function(){return this;};",
    "__appWritable.prototype.off=function(){return this;};",
    "__appWritable.prototype.emit=function(){return false;};",
    "__appWritable.prototype.write=function(cb){if(typeof cb==='function')cb();return true;};",
    "__appWritable.prototype.end=function(cb){if(typeof cb==='function')cb();return this;};",
    "__appWritable.prototype.destroy=function(){return this;};",
    "__appWritable.prototype.cork=function(cb){if(typeof cb==='function')cb();return undefined;};",
    "__appWritable.prototype.uncork=function(){return undefined;};",
    "__appWritable.prototype.setDefaultEncoding=function(){return this;};",
    "__appWritable.prototype[Symbol.toStringTag]='Writable';",
    "function __appDuplex(){}",
    "__appDuplex.prototype=Object.create(__appReadable.prototype);",
    "var __appTransform=__appDuplex;",
    "var __appPassThrough=__appDuplex;",
    "__appFac.Readable=__appReadable;",
    "__appFac.Writable=__appWritable;",
    "__appFac.Duplex=__appDuplex;",
    "__appFac.Transform=__appTransform;",
    "__appFac.PassThrough=__appPassThrough;",
    "__appFac.Stream=__appReadable;",
    "__appFac.pipeline=function(){return Promise.resolve();};",
    "__appFac.finished=function(){return Promise.resolve();};",
    "__appFac.addAbortListener=function(){return function(){};};",
    "__appFac.removeAbortListener=function(){};",
    "__appFac.getDefaultHighWaterMark=function(){return 65536;};",
    "__appFac.setDefaultHighWaterMark=function(){};",
    "__appFac.isDisturbed=function(){return false;};",
    "__appFac.isReadable=function(){return true;};",
    "__appFac.isWritable=function(){return true;};",
    "__appFac.isDuplex=function(){return false;};",
    "__appFac.isTransform=function(){return false;};",
    "__appFac.isReadableNodeStream=function(){return false;};",
    "__appFac.isWritableNodeStream=function(){return false;};",
    "__appFac.constants={};",
    "__appFac.platform=function(){return 'darwin';};",
    "__appFac.cpus=function(){return [];};",
     
     
     
     
     
     
    "var __noopFs=function(){return function(){return '{}';};};",
    "var __noopFsSync=function(){return function(){return false;};};",
    "__appFac.readFileSync=__noopFs();",
    "__appFac.readFile=__noopFs();",
    "__appFac.writeFileSync=__noopFsSync();",
    "__appFac.writeFile=__noopFsSync();",
    "__appFac.existsSync=__noopFsSync();",
    "__appFac.statSync=__noopFsSync();",
    "__appFac.readdirSync=__noopFsSync();",
    "__appFac.mkdirSync=__noopFsSync();",
    "__appFac.openSync=__noopFsSync();",
    "__appFac.closeSync=__noopFsSync();",
    "__appFac.promises={readFile:__noopFs(),writeFile:__noopFsSync(),stat:__noopFsSync(),mkdir:__noopFsSync(),readdir:__noopFsSync(),cp:__noopFsSync(),rm:__noopFsSync(),rename:__noopFsSync(),realpath:__noopFs(),access:__noopFsSync()};",
     
     
     
    "__appFac.execFile=__noopFs();",
    "__appFac.exec=__noopFs();",
    "__appFac.spawn=__noopFs();",
     
    "__appFac.promisify=function(fn){if(typeof fn!=='function')return fn;return function(){return Promise.resolve(undefined);};};",
    "__appFac.types={isUint8Array:function(){return false;},isDate:function(){return false;}};",
    "if(typeof process!=='undefined'){if(typeof process.getMaxListeners!=='function'){process.getMaxListeners=function(){return 0;};process.setMaxListeners=function(){};}process.versions={};process.features={};process.argv=[];process.execPath='/';process.exit=function(){};process.getBuiltinModule=function(){return undefined;};process.version='v0.0.0';process.platform='darwin';if(!process.stderr){process.stderr={fd:1,write:function(){},_handle:{}};}if(!process.stdout){process.stdout={fd:1,write:function(){},_handle:{}};}process.stderr.fd=process.stderr.fd||1;}",
     
     
     
     
     
     
     
     
    "var __appExports = Object.assign({default: __appFac, EventEmitter: __appFac}, __appFac);",
    "export default __appExports;",
  ].join("");
}

 







function buildAppDepsPatch(): string {
  return buildAppExternalPatch().replace(/export default __appExports;/, "");
}

 








function cspDevRelax() {
  return {
    name: "app:csp-dev-relax",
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
  const patchBody = buildAppExternalPatch();
   
   
  const depsPatchBody = buildAppDepsPatch();
  return {
    name: "app:renderer-node-external-patch",
    enforce: "pre",
    load(id: string): { code: string; map: null } | null | undefined {
       
       
       
       
       
       
       
       
      if (id.startsWith("browser-external:") || id.startsWith("__vite-browser-external:")) {
        return { code: buildAppExternalPatch(), map: null };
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
          "module.exports=__appFac",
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
                test: /packages\/capability\/app-email\/src\//,
                priority: 30,
              },
              {
                name: "capability-calendar",
                test: /packages\/capability\/app-calendar\/src\//,
                priority: 30,
              },
              {
                name: "capability-mcp-client",
                test: /packages\/capability\/app-mcp-client\/src\//,
                priority: 30,
              },
              {
                name: "capability-authorization",
                test: /packages\/capability\/app-authorization\/src\//,
                priority: 30,
              },
              {
                name: "collaboration-coordinator",
                test: /packages\/collaboration\/app-coordinator\/src\//,
                priority: 30,
              },
              {
                name: "collaboration-policy",
                test: /packages\/collaboration\/app-policy\/src\//,
                priority: 30,
              },
              {
                name: "collaboration-task",
                test: /packages\/collaboration\/app-task\/src\//,
                priority: 30,
              },
              {
                name: "collaboration-evidence",
                test: /packages\/collaboration\/app-evidence\/src\//,
                priority: 30,
              },
              {
                name: "collaboration-room",
                test: /packages\/collaboration\/app-room\/src\//,
                priority: 30,
              },
              {
                name: "collaboration-inbox",
                test: /packages\/collaboration\/app-inbox\/src\//,
                priority: 30,
              },
              {
                name: "collaboration-network",
                test: /packages\/collaboration\/app-network\/src\//,
                priority: 30,
              },
              {
                name: "auth-casdoor",
                test: /packages\/auth\/app-casdoor\/src\//,
                priority: 30,
              },
              {
                name: "auth-permission",
                test: /packages\/auth\/app-permission\/src\//,
                priority: 30,
              },
              {
                name: "fs-fs-local",
                test: /packages\/fs\/app-fs-local\/src\//,
                priority: 30,
              },
              {
                name: "team-team",
                test: /packages\/team\/app-team\/src\//,
                priority: 30,
              },
              {
                name: "logging-main",
                test: /packages\/core\/app-logging-main\/src\//,
                priority: 30,
              },
              {
                name: "dsh-core",
                test: /packages\/runtime\/app-dsh-core\/src\//,
                priority: 30,
              },
              {
                name: "plugin-host",
                test: /packages\/runtime\/app-plugin-host\/src\//,
                priority: 30,
              },
              {
                name: "bundle-base",
                test: /packages\/bundle\/app-base\/src\//,
                priority: 30,
              },
              {
                name: "pi-bridge",
                test: /electron\/main\/agent\/pi-bridge\//,
                priority: 30,
              },
              {
                name: "storage",
                test: /packages\/runtime\/app-storage\/src\//,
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
        entry: resolve(repoRoot, "src/app/code/electronPreload/index.ts"),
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

   
   
   
   
   
   
});