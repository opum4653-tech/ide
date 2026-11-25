 









      (function () {
        var g = globalThis;
        if (typeof g.global === "undefined") g.global = g;
        if (typeof g.process === "undefined") {
          g.process = {
            env: {},
            platform: "darwin",
            pid: 0,
            cwd: function () { return "/"; },
            homedir: function () { return "/"; },
            getMaxListeners: function () { return 0; },
            setMaxListeners: function () {},
          };
        }
        if (typeof g.Buffer === "undefined") {
           
           
           
           
           
           
           
           
          function makeBuf(len) {
            var u8 = new Uint8Array(len);
            u8.toString = function () { return ""; };
            u8.write = function () { return 0; };
            u8.slice = function (s, e) { return makeBuf((e == null ? u8.length : e) - (s || 0)); };
            u8.copy = function () { return 0; };
            u8.fill = function () { return u8; };
            u8.equals = function () { return false; };
            u8.compare = function () { return 0; };
            u8.indexOf = function () { return -1; };
            u8.includes = function () { return false; };
            u8.readUInt32BE = function () { return 0; };
            u8.writeUInt32BE = function () { return 4; };
            return u8;
          }
          var BufferCtor = function Buffer(arg) {
            if (arg == null) return makeBuf(0);
            if (typeof arg === "number") return makeBuf(arg);
            if (ArrayBuffer.isView(arg)) return makeBuf(arg.length);
            return makeBuf(0);
          };
          BufferCtor.from = function () { return makeBuf(0); };
          BufferCtor.alloc = function (n) { return makeBuf(n); };
          BufferCtor.allocUnsafe = function (n) { return makeBuf(n); };
          BufferCtor.allocUnsafeSlow = function (n) { return makeBuf(n); };
          BufferCtor.isBuffer = function () { return false; };
          BufferCtor.isAscii = function () { return true; };
          BufferCtor.byteLength = function (input) {
            if (typeof input === "string") return input.length;
            if (ArrayBuffer.isView(input)) return input.length;
            return 0;
          };
          BufferCtor.concat = function (list) { return makeBuf(list.length); };
          BufferCtor.compare = function () { return 0; };
          BufferCtor.Symbol = { species: Symbol("Buffer.species") };
          BufferCtor[Symbol.species] = BufferCtor;
          g.Buffer = BufferCtor;
        }
         
         
        var ext = g.__vite_browser_external__;
        if (ext) {
          if (typeof ext.fileURLToPath !== "function") ext.fileURLToPath = function () { return ""; };
          if (typeof ext.pathToFileURL !== "function") ext.pathToFileURL = function (p) { return "file://" + (p || ""); };
          if (typeof ext.createRequire !== "function") ext.createRequire = function () { return function (id) { if (id === "node:events") return { EventEmitter: function () {} }; return undefined; }; };
           
           
           
           
           
           
           
           
           
          var SHIM = {
            constants: {},
            EventEmitter: function () {},
            createRequire: function () { return function () { return undefined; }; },
            fileURLToPath: function () { return ""; },
            pathToFileURL: function (p) { return new URL("file://" + (p || "")); },
            platform: function () { return "darwin"; },
            tmpdir: function () { return "/"; },
            homedir: function () { return "/"; },
            cpus: function () { return []; },
            env: {},
            cwd: function () { return "/"; },
            isatty: function () { return false; },
            setRawMode: function () {},
            promisify: function (fn) { return function () { return Promise.resolve(undefined); }; },
            types: { isUint8Array: function () { return false; }, isDate: function () { return false; } },
            deprecate: function (fn) { return fn; },
            format: function () { return ""; },
            inspect: function () { return ""; },
            debuglog: function () { return function () {}; },
            isDeepStrictEqual: function () { return false; },
            channel: function (name) { return { name: name, subscribe: function () { return function () {}; }, publish: function () {}, unsubscribe: function () {} }; },
            hasSubscribers: function () { return false; },
            subscribe: function () { return function () {}; },
            unsubscribe: function () {},
            channel$1: undefined,
            getMaxListeners: function () { return 0; },
            setMaxListeners: function () {},
            Buffer: g.Buffer,
            dirname: function () { return "/"; },
            basename: function () { return ""; },
            extname: function () { return ""; },
            join: function () { return "/"; },
            resolve: function () { return "/"; },
            isAbsolute: function () { return true; }
          };
           
           
           
           
          if (!ext.__patched) {
            for (var key in SHIM) {
              if (typeof ext[key] === "undefined") {
                try { ext[key] = SHIM[key]; } catch (_) {}
              }
            }
            ext.__patched = true;
          }
        }
      })();
