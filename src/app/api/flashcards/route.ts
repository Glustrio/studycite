// POST /api/flashcards — generate source-cited flashcards from the materials.
//
// Body: { sourceIds?: string[] }
// Response (JSON): { cards: Flashcard[], hadUnparsed, status, message? }
//
// Non-streaming: flashcard generation collects the full cited answer then parses
// cards, so there's nothing to stream incrementally. See flashcards.ts for why
// citations force this shape (citations + structured outputs can't combine).

import { NextRequest, NextResponse } from "next/server";
import { getStore } from "@/lib/store";
import { planMaterials } from "@/lib/materials";
import { generateFlashcards } from "@/lib/flashcards";

export const runtime = "nodejs";
export const maxDuration = 300;

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({}));
  const sourceIds: string[] | undefined = body?.sourceIds;

  const store = getStore();
  const all = await store.list();
  const sources =
    sourceIds && sourceIds.length > 0
      ? all.filter((s) => sourceIds.includes(s.id))
      : all;

  if (sources.length === 0) {
    return NextResponse.json(
      { cards: [], status: "error", message: "No materials uploaded yet." },
      { status: 400 },
    );
  }

  // Use a generic prompt to plan materials (flashcards cover everything).
  const plan = await planMaterials(
    sources,
    "key concepts definitions important facts",
  );
  const result = await generateFlashcards({
    sources: plan.sources,
    chunks: plan.chunks,
  });

  const status = result.status === "error" ? 500 : 200;
  return NextResponse.json(result, { status });
}
