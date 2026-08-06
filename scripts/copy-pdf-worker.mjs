// Copy the PDF.js worker into /public so the browser viewer can load it from
// /pdf.worker.min.mjs. Runs on postinstall and is safe to re-run.
import { copyFile, mkdir, access } from "node:fs/promises";
import path from "node:path";

const candidates = [
  "node_modules/pdfjs-dist/build/pdf.worker.min.mjs",
  "node_modules/pdfjs-dist/build/pdf.worker.mjs",
];

async function main() {
  await mkdir("public", { recursive: true });
  for (const src of candidates) {
    try {
      await access(src);
      await copyFile(src, path.join("public", "pdf.worker.min.mjs"));
      console.log(`[copy-pdf-worker] copied ${src} -> public/pdf.worker.min.mjs`);
      return;
    } catch {
      // try next candidate
    }
  }
  console.warn(
    "[copy-pdf-worker] pdf.worker not found in node_modules yet — will copy on next install.",
  );
}

main();
