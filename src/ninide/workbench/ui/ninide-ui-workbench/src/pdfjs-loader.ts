 










import type * as PdfjsNS from "pdfjs-dist";
import workerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";

let cached: Promise<typeof PdfjsNS> | null = null;

 
export function loadPdfJs(): Promise<typeof PdfjsNS> {
  if (!cached) {
    cached = import("pdfjs-dist").then((pdfjs) => {
      pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;
      return pdfjs;
    });
  }
  return cached;
}
