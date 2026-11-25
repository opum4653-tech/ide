 
 
 
 
export {
  extractDocxFromZip,
  extractPptxFromZip,
  extractSheetFromZip,
  readZipFromBase64,
  makeDocZipReader,
  searchKb,
  listKbProvidersWithStats,
  registerKbProvider,
  unregisterKbProvider,
  rebuildAllKbProviders,
  createLocalKbProvider,
} from "../index";

export type {
  ZipReader,
  KbEntry,
  KbIndexStats,
} from "../index";
