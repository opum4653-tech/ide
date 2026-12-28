declare module "which" {
  interface WhichOptions {
    nothrow?: boolean;
    all?: boolean;
    path?: string;
    pathExt?: string;
  }
  function which(cmd: string, options: { nothrow: true } & WhichOptions): Promise<string | null>;
  function which(cmd: string, options?: WhichOptions): Promise<string>;
  namespace which {
    function sync(cmd: string, options: { nothrow: true } & WhichOptions): string | null;
    function sync(cmd: string, options?: WhichOptions): string;
  }
  export default which;
}
