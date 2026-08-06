// POST /api/chat — stream a cited answer over the uploaded materials.
//
// Body: { question: string, sourceIds?: string[] }  (omit sourceIds to use all)
// Response: Server-Sent Events. Each `data:` line is a JSON StreamEvent from
// the Anthropic client (text | citation | done | refusal | error | no_key),
// plus a leading `plan` event describing direct-vs-chunked mode.

import { NextRequest } from "next/server";
import { getStore } from "@/lib/store";
import { planMaterials } from "@/lib/materials";
import { askWithCitations } from "@/lib/anthropic";

export const runtime = "nodejs";
export const maxDuration = 300;

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => null);
  const question: string | undefined = body?.question;
  const sourceIds: string[] | undefined = body?.sourceIds;

  if (!question || typeof question !== "string" || !question.trim()) {
    return new Response(JSON.stringify({ error: "Missing `question`." }), {
      status: 400,
      headers: { "content-type": "application/json" },
    });
  }

  const store = getStore();
  const all = await store.list();
  const sources =
    sourceIds && sourceIds.length > 0
      ? all.filter((s) => sourceIds.includes(s.id))
      : all;

  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      const send = (obj: unknown) =>
        controller.enqueue(encoder.encode(`data: ${JSON.stringify(obj)}\n\n`));

      try {
        if (sources.length === 0) {
          send({
            type: "error",
            message: "No materials uploaded yet. Upload a PDF or video first.",
          });
          return; // `finally` closes the controller — don't double-close here.
        }

        const plan = await planMaterials(sources, question);
        send({
          type: "plan",
          mode: plan.mode,
          sourceCount: sources.length,
          chunkCount: plan.chunks?.length,
        });

        for await (const ev of askWithCitations({
          question,
          sources: plan.sources,
          chunks: plan.chunks,
        })) {
          send(ev);
        }
      } catch (err) {
        send({
          type: "error",
          message: err instanceof Error ? err.message : "Server error.",
        });
      } finally {
        controller.close();
      }
    },
  });

  return new Response(stream, {
    headers: {
      "content-type": "text/event-stream; charset=utf-8",
      "cache-control": "no-cache, no-transform",
      connection: "keep-alive",
    },
  });
}
