// ─────────────────────────────────────────────────────────────────────────────
// Server-side PDF → per-page text extraction, for the chunked/retrieval path.
//
// NOTE: In DIRECT mode we don't need this — we send the raw PDF bytes to the
// model and it cites page numbers natively. This extraction is only used to
// build retrieval chunks for large material, where each chunk must carry its
// page number so citations still resolve.
//
// Uses pdfjs-dist's legacy build (works under Node). Kept defensive: if
// extraction fails for a page, that page yields empty text rather than
// aborting the whole document.
// ─────────────────────────────────────────────────────────────────────────────

import type { PdfPageText } from "./chunk";

export interface PdfExtractResult {
  pages: PdfPageText[];
  pageCount: number;
}

/**
 * Extract per-page text from a PDF given its raw bytes.
 * Returns one PdfPageText per page (1-indexed), preserving reading order.
 */
export async function extractPdfPages(
  bytes: Uint8Array,
): Promise<PdfExtractResult> {
  // Import the legacy build lazily so this module is safe to import in contexts
  // that never call it (and so the heavy dep isn't loaded at cold start).
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const pdfjs: any = await import("pdfjs-dist/legacy/build/pdf.mjs");
  // Disable the worker in Node; run on the main thread.
  if (pdfjs.GlobalWorkerOptions) pdfjs.GlobalWorkerOptions.workerSrc = "";

  const loadingTask = pdfjs.getDocument({
    data: bytes,
    // Avoid fetching external cmaps/fonts on the server.
    useSystemFonts: true,
    isEvalSupported: false,
  });
  const doc = await loadingTask.promise;
  const pages: PdfPageText[] = [];

  for (let pageNum = 1; pageNum <= doc.numPages; pageNum++) {
    let text = "";
    try {
      const page = await doc.getPage(pageNum);
      const content = await page.getTextContent();
      text = content.items
        .map((item: { str?: string }) => ("str" in item ? item.str : ""))
        .join(" ")
        .replace(/\s+/g, " ")
        .trim();
    } catch {
      text = ""; // best-effort: skip unreadable page
    }
    pages.push({ page: pageNum, text });
  }

  return { pages, pageCount: doc.numPages };
}
