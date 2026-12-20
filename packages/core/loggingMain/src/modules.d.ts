declare module "pino-roll" {
  export interface PinoRollOptions {
    file: string;
    size?: string | number;
    frequency?: string | number;
    limit?: { count?: number; removeOtherLogFiles?: boolean };
    mkdir?: boolean;
  }
  type PinoRollFn = (options: PinoRollOptions) => Promise<NodeJS.WritableStream>;
  const pinoRoll: PinoRollFn;
  export default pinoRoll;
}
