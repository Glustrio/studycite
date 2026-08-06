// Citation-accuracy eval runner.
//
//   npm run eval
//
// Loads the sample PDF, asks each eval question with citations enabled, and
// checks that the answer's citations land on the expected page (and, for the
// "not in material" case, that the model declines rather than fabricating a
// citation). Prints a scorecard and exits non-zero if accuracy is below the
// threshold — so it can gate CI.
//
// Skips gracefully (exit 0, clear message) when ANTHROPIC_API_KEY is unset, so
// it never breaks a keyless environment.

import { readFileSync, existsSync } from "node:fs";
import path from "node:path";
import { CASES, type EvalCase } from "./cases";
import { askWithCitations, hasApiKey } from "../src/lib/anthropic";
import type { Citation, SourceDoc } from "../src/lib/types";

const SAMPLE_PDF = path.join(process.cwd(), "samples", "cell-biology.pdf");
const PASS_THRESHOLD = 0.8; // 80% of cases must pass

interface CaseResult {
  id: string;
  pass: boolean;
  detail: string;
}

async function runCase(doc: SourceDoc, c: EvalCase): Promise<CaseResult> {
  const citations: Citation[] = [];
  let text = "";
  let terminal = "";

  for await (const ev of askWithCitations({ question: c.question, sources: [doc] })) {
    if (ev.type === "text" && ev.text) text += ev.text;
    else if (ev.type === "citation" && ev.citation) citations.push(ev.citation);
    else if (ev.type === "refusal") terminal = "refusal";
    else if (ev.type === "error") terminal = `error: ${ev.message}`;
  }

  // Case: fact not in material — expect no citations (model should decline).
  if (c.expectedPage === -1) {
    const pass = citations.length === 0;
    return {
      id: c.id,
      pass,
      detail: pass
        ? "correctly produced no citation for out-of-material question"
        : `expected no citation, got ${citations.length}`,
    };
  }

  if (terminal) {
    return { id: c.id, pass: false, detail: terminal };
  }

  // Find a page citation matching the expected page.
  const pageHits = citations.filter(
    (cit) => cit.location.type === "page" && cit.location.startPage <= c.expectedPage && cit.location.endPage >= c.expectedPage,
  );
  if (pageHits.length === 0) {
    const got = citations
      .map((cit) => (cit.location.type === "page" ? `p.${cit.location.startPage}` : "char"))
      .join(", ");
    return {
      id: c.id,
      pass: false,
      detail: `expected a citation on page ${c.expectedPage}, got [${got || "none"}]`,
    };
  }

  // Optionally check cited text.
  if (c.expectCitedTextIncludes) {
    const needle = c.expectCitedTextIncludes.toLowerCase();
    const ok = pageHits.some((h) => h.citedText.toLowerCase().includes(needle));
    if (!ok) {
      return {
        id: c.id,
        pass: false,
        detail: `page ${c.expectedPage} cited, but none of the cited text included "${c.expectCitedTextIncludes}"`,
      };
    }
  }

  return { id: c.id, pass: true, detail: `cited page ${c.expectedPage} correctly` };
}

async function main() {
  if (!hasApiKey()) {
    console.log(
      "\n⏭  Skipping citation-accuracy eval: ANTHROPIC_API_KEY not set.\n" +
        "   Set it in .env.local (see SETUP.md) to run the eval against the model.\n" +
        "   The pure-logic unit tests (npm test) run without a key and cover the\n" +
        "   citation-resolution logic directly.\n",
    );
    process.exit(0);
  }

  if (!existsSync(SAMPLE_PDF)) {
    console.error(
      `Sample PDF not found at ${SAMPLE_PDF}. Run: npm run gen:samples`,
    );
    process.exit(1);
  }

  const pdfBase64 = readFileSync(SAMPLE_PDF).toString("base64");
  const doc: SourceDoc = {
    id: "eval-pdf",
    kind: "pdf",
    title: "cell-biology.pdf",
    pdfBase64,
  };

  console.log(`\nRunning ${CASES.length} citation-accuracy cases…\n`);
  const results: CaseResult[] = [];
  for (const c of CASES) {
    const r = await runCase(doc, c);
    results.push(r);
    console.log(`  ${r.pass ? "✅" : "❌"}  ${r.id.padEnd(28)} ${r.detail}`);
  }

  const passed = results.filter((r) => r.pass).length;
  const accuracy = passed / results.length;
  console.log(
    `\nScore: ${passed}/${results.length} (${(accuracy * 100).toFixed(0)}%). Threshold: ${(PASS_THRESHOLD * 100).toFixed(0)}%.\n`,
  );

  if (accuracy < PASS_THRESHOLD) {
    console.error("Citation accuracy below threshold — failing.");
    process.exit(1);
  }
  console.log("Citation accuracy OK.\n");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
