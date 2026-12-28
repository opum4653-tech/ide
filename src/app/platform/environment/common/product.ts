import productManifest from "../../../../../product.json";

export interface IProductConfiguration {
  readonly nameShort: string;
  readonly nameLong: string;
  readonly applicationName: string;
  readonly dataFolderName: string;
  readonly win32MutexName: string;
  readonly appId: string;
  readonly domain: string;
  readonly urlProtocol: string;
  readonly licenseName: string;
  readonly version: string;
  readonly updateUrl?: string;
  readonly quality?: string;
  readonly commit?: string;
}

export const product: IProductConfiguration = productManifest;

export default product;
