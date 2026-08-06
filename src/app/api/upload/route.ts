// POST /api/upload — accept a PDF or video file, persist it as a SourceDoc.
//
// PDFs: stored as base64 (sent directly to the model with native page citations)
//        and page count is read for display.
// Videos: transcribed via the configured provider (default stub — see
//        transcription.ts). An optional `transcript` form field (JSON segments)
//        bypasses ASR entirely.
//
// Guardrails: validates file type and size; returns clear 400s.

import { NextRequest, NextResponse } from "next/server";
import { randomUUID } from "node:crypto";
import { getStore } from "@/lib/store";
import { getTranscriptionProvider } from "@/lib/transcription";
import { flattenTranscript } from "@/lib/transcript";
import { extractPdfPages } from "@/lib/pdf-extract";
import type { SourceDoc, TranscriptSegment } from "@/lib/types";

export const runtime = "nodejs";
export const maxDuration = 300;

const MAX_PDF_BYTES = 32 * 1024 * 1024; // 32MB (API PDF request limit)
const MAX_VIDEO_BYTES = 200 * 1024 * 1024; // 200MB local cap

export async function POST(req: NextRequest) {
  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    return NextResponse.json(
      { error: "Expected multipart/form-data with a `file` field." },
      { status: 400 },
    );
  }

  const file = form.get("file");
  if (!(file instanceof File)) {
    return NextResponse.json({ error: "Missing `file`." }, { status: 400 });
  }

  const name = file.name || "upload";
  const isPdf =
    file.type === "application/pdf" || name.toLowerCase().endsWith(".pdf");
  const isVideo =
    file.type.startsWith("video/") || /\.(mp4|mov|webm|mkv|m4v)$/i.test(name);

  if (!isPdf && !isVideo) {
    return NextResponse.json(
      { error: "Only PDF and video files are supported." },
      { status: 400 },
    );
  }

  const bytes = new Uint8Array(await file.arrayBuffer());

  if (isPdf && bytes.byteLength > MAX_PDF_BYTES) {
    return NextResponse.json(
      { error: `PDF exceeds ${MAX_PDF_BYTES / 1024 / 1024}MB limit.` },
      { status: 400 },
    );
  }
  if (isVideo && bytes.byteLength > MAX_VIDEO_BYTES) {
    return NextResponse.json(
      { error: `Video exceeds ${MAX_VIDEO_BYTES / 1024 / 1024}MB limit.` },
      { status: 400 },
    );
  }

  const store = getStore();
  const id = randomUUID();

  try {
    if (isPdf) {
      const base64 = Buffer.from(bytes).toString("base64");
      // Best-effort page count for display (doesn't block on failure).
      let pageCount: number | undefined;
      try {
        pageCount = (await extractPdfPages(bytes)).pageCount;
      } catch (e) {
        console.error("[upload] PDF page-count extraction failed:", e);
        pageCount = undefined;
      }
      const doc: SourceDoc = {
        id,
        kind: "pdf",
        title: name,
        pageCount,
        pdfBase64: base64,
      };
      await store.put(doc);
      return NextResponse.json({
        id,
        kind: "pdf",
        title: name,
        pageCount,
      });
    }

    // Video: optional provided transcript, else provider.
    let providedSegments: TranscriptSegment[] | undefined;
    const transcriptField = form.get("transcript");
    if (typeof transcriptField === "string" && transcriptField.trim()) {
      try {
        providedSegments = JSON.parse(transcriptField);
      } catch {
        return NextResponse.json(
          { error: "`transcript` field is not valid JSON." },
          { status: 400 },
        );
      }
    }

    const segments = await getTranscriptionProvider().transcribe({
      filename: name,
      providedSegments,
    });
    const transcriptText = flattenTranscript(segments).text;

    // NOTE: for a real deploy, store the video in blob storage and set videoUrl
    // to its URL. In local/dev we keep the video client-side (object URL) and
    // only persist the transcript here — see SETUP.md → Storage.
    const doc: SourceDoc = {
      id,
      kind: "video",
      title: name,
      segments,
      transcriptText,
    };
    await store.put(doc);
    return NextResponse.json({
      id,
      kind: "video",
      title: name,
      segmentCount: segments.length,
      usedPlaceholderTranscript: !providedSegments,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Upload failed.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

// GET /api/upload — list stored sources (for populating the UI on load).
export async function GET() {
  const store = getStore();
  const sources = await store.list();
  // Strip heavy fields for the list view.
  return NextResponse.json(
    sources.map((s) => ({
      id: s.id,
      kind: s.kind,
      title: s.title,
      pageCount: s.pageCount,
      segmentCount: s.segments?.length,
    })),
  );
}
