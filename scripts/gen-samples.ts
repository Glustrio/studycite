// Generate sample study materials so the app is demoable with zero setup:
//   • samples/cell-biology.pdf   — a small multi-page PDF with known content,
//     so eval cases can assert "this fact is cited to page N".
//   • samples/lecture.transcript.json — timestamped transcript segments you can
//     upload alongside any video (or use as a standalone transcript source).
//
// Run: npm run gen:samples

import { PDFDocument, StandardFonts, rgb } from "pdf-lib";
import { promises as fs } from "node:fs";
import path from "node:path";

// Page content is deliberately fact-dense and page-distinct so citation
// accuracy is checkable: each key fact lives on exactly one page.
const PAGES: { title: string; body: string[] }[] = [
  {
    title: "1. The Cell",
    body: [
      "The cell is the basic structural and functional unit of all living organisms.",
      "Cells were first observed by Robert Hooke in 1665 using an early microscope.",
      "There are two broad categories: prokaryotic cells and eukaryotic cells.",
    ],
  },
  {
    title: "2. The Mitochondrion",
    body: [
      "The mitochondrion is the powerhouse of the cell.",
      "It produces ATP through the process of cellular respiration.",
      "Mitochondria contain their own DNA, separate from the nucleus.",
    ],
  },
  {
    title: "3. Photosynthesis",
    body: [
      "Photosynthesis occurs in the chloroplast of plant cells.",
      "It converts carbon dioxide and water into glucose using light energy.",
      "The green pigment chlorophyll absorbs light for this reaction.",
    ],
  },
  {
    title: "4. Cell Division",
    body: [
      "Mitosis is the process by which one cell divides into two identical nuclei.",
      "Mitosis has four phases: prophase, metaphase, anaphase, and telophase.",
      "Meiosis, by contrast, produces four genetically distinct gametes.",
    ],
  },
];

const TRANSCRIPT = [
  { start: 0, end: 9, text: "Welcome to today's lecture on cell biology." },
  { start: 9, end: 20, text: "We will start with the mitochondrion, which is the powerhouse of the cell and produces ATP." },
  { start: 20, end: 34, text: "Next, photosynthesis happens in the chloroplast and converts carbon dioxide and water into glucose." },
  { start: 34, end: 50, text: "Finally, mitosis divides one cell into two identical nuclei across four phases: prophase, metaphase, anaphase, and telophase." },
];

async function main() {
  const outDir = path.join(process.cwd(), "samples");
  await fs.mkdir(outDir, { recursive: true });

  // --- PDF ---
  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  for (const { title, body } of PAGES) {
    const page = pdf.addPage([612, 792]); // US Letter
    let y = 720;
    page.drawText(title, { x: 60, y, size: 22, font: bold, color: rgb(0.1, 0.1, 0.2) });
    y -= 44;
    for (const line of body) {
      // wrap long lines crudely at ~80 chars
      for (const wrapped of wrap(line, 80)) {
        page.drawText(wrapped, { x: 60, y, size: 13, font, color: rgb(0, 0, 0) });
        y -= 22;
      }
      y -= 8;
    }
  }
  const pdfBytes = await pdf.save();
  await fs.writeFile(path.join(outDir, "cell-biology.pdf"), pdfBytes);
  console.log(`Wrote samples/cell-biology.pdf (${PAGES.length} pages)`);

  // --- Transcript ---
  await fs.writeFile(
    path.join(outDir, "lecture.transcript.json"),
    JSON.stringify(TRANSCRIPT, null, 2),
  );
  console.log(`Wrote samples/lecture.transcript.json (${TRANSCRIPT.length} segments)`);
}

function wrap(text: string, width: number): string[] {
  const words = text.split(" ");
  const lines: string[] = [];
  let cur = "";
  for (const w of words) {
    if ((cur + " " + w).trim().length > width) {
      lines.push(cur.trim());
      cur = w;
    } else {
      cur += " " + w;
    }
  }
  if (cur.trim()) lines.push(cur.trim());
  return lines;
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
