// The pdfjs-dist ESM entrypoints don't ship declarations for these deep import
// paths in the version we use. We interact with the library dynamically in the
// viewer/extractor, so a permissive module declaration is sufficient and keeps
// the strict typecheck clean.
declare module "pdfjs-dist/build/pdf.mjs" {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const pdfjs: any;
  export = pdfjs;
}

declare module "pdfjs-dist/legacy/build/pdf.mjs" {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const pdfjs: any;
  export = pdfjs;
}
