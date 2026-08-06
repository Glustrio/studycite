// ─────────────────────────────────────────────────────────────────────────────
// Video transcription provider.
//
// Turning a video into segment-level timestamped text requires an ASR service
// (Whisper, Deepgram, AssemblyAI, …). That's an external dependency with a key,
// so the DEFAULT here is a stub that does NOT call any service. Instead it
// accepts a transcript you supply directly:
//
//   • The upload API accepts an optional `transcript` field (JSON array of
//     {start, end, text} segments). If provided, we use it as-is.
//   • Otherwise the stub returns a clearly-labeled placeholder transcript so the
//     citation → timestamp → video-seek flow is fully demoable end-to-end
//     without any ASR key.
//
// TO ENABLE REAL TRANSCRIPTION: implement `HostedTranscriptionProvider` against
// your ASR of choice and select it via TRANSCRIPTION_PROVIDER. See SETUP.md →
// Transcription. The TranscriptionProvider interface is the seam; callers are
// unchanged.
// ─────────────────────────────────────────────────────────────────────────────

import type { TranscriptSegment } from "./types";

export interface TranscriptionInput {
  /** Original filename, used only for messages. */
  filename: string;
  /** Caller-supplied transcript segments, if any (skips ASR entirely). */
  providedSegments?: TranscriptSegment[];
}

export interface TranscriptionProvider {
  transcribe(input: TranscriptionInput): Promise<TranscriptSegment[]>;
}

/** The zero-dependency default. Uses provided segments, else a placeholder. */
class StubTranscriptionProvider implements TranscriptionProvider {
  async transcribe(input: TranscriptionInput): Promise<TranscriptSegment[]> {
    if (input.providedSegments && input.providedSegments.length > 0) {
      return input.providedSegments;
    }
    // Placeholder transcript — labeled so it's obvious this is not real ASR.
    // Lets the whole video citation → "jump to 12:34" path be demonstrated.
    return [
      {
        start: 0,
        end: 8,
        text: `[Placeholder transcript for "${input.filename}". No transcription provider configured — see SETUP.md → Transcription. Upload with a transcript, or wire up an ASR provider to get real timestamps.]`,
      },
      {
        start: 8,
        end: 16,
        text: "This segment demonstrates that a citation into the transcript resolves to a timestamp, which the UI renders as a jump-to link on the video player.",
      },
    ];
  }
}

/**
 * PLACEHOLDER: a hosted-ASR implementation. Left unimplemented on purpose — it
 * requires an external service + key you must supply. Fill in `transcribe`
 * against your provider's API (see SETUP.md for a Deepgram/AssemblyAI sketch).
 */
class HostedTranscriptionProvider implements TranscriptionProvider {
  async transcribe(_input: TranscriptionInput): Promise<TranscriptSegment[]> {
    throw new Error(
      "TRANSCRIPTION_PROVIDER is set to a hosted provider, but HostedTranscriptionProvider is a placeholder. " +
        "Implement it against your ASR API (see SETUP.md → Transcription), or set TRANSCRIPTION_PROVIDER=stub.",
    );
  }
}

export function getTranscriptionProvider(): TranscriptionProvider {
  const provider = process.env.TRANSCRIPTION_PROVIDER || "stub";
  if (provider === "stub") return new StubTranscriptionProvider();
  return new HostedTranscriptionProvider();
}
