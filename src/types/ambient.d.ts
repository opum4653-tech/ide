 
 
 
 
 
 
 
 
 
 
 
 
 
 
 
 
 

/// <reference types="vite/client" />

 
 
 
 
 
 
 
 
 
 
 
 
 
 
 
 
 
 
 
declare module "lucide-react/dist/esm/icons/*" {
  import type { LucideIcon } from "lucide-react";

  const Icon: LucideIcon;

  export default Icon;
}

declare module "path-browserify" {
  export function basename(p: string, ext?: string): string;
  export function dirname(p: string): string;
  export function extname(p: string): string;
  export function join(...paths: string[]): string;
  export function normalize(p: string): string;
  export function resolve(...paths: string[]): string;
  export function isAbsolute(p: string): boolean;
  export function relative(from: string, to: string): string;
  const pathBrowserify: {
    basename: typeof basename;
    dirname: typeof dirname;
    extname: typeof extname;
    join: typeof join;
    normalize: typeof normalize;
    resolve: typeof resolve;
    isAbsolute: typeof isAbsolute;
    relative: typeof relative;
    sep: string;
    delimiter: string;
  };
  export default pathBrowserify;
}

declare module "mime-db" {
  export interface MimeEntry {
    source?: string;
    extensions?: readonly string[];
    compressible?: boolean;
    charset?: string;
  }
  const db: Record<string, MimeEntry>;
  export default db;
}

declare module "semver" {
  export function valid(version: string | null | undefined, loose?: boolean): string | null;
  export function satisfies(version: string, range: string, loose?: boolean): boolean;
  export function validRange(range: string | null | undefined, loose?: boolean): string | null;
  export function gte(v1: string, v2: string, loose?: boolean): boolean;
  export function lt(v1: string, v2: string, loose?: boolean): boolean;
  const semver: {
    valid: typeof valid;
    satisfies: typeof satisfies;
    validRange: typeof validRange;
    gte: typeof gte;
    lt: typeof lt;
  };
  export default semver;
}
