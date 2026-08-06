# SETUP — things you may want to wire up manually

StudyCite runs end-to-end out of the box with sensible, zero-setup defaults. This file documents the **placeholders** — the seams where you can plug in external services when you're ready. Each is optional; the app works without them.

Everything is selected via environment variables in `.env.local` (copy from `.env.example`). Nothing here is required to run the app or pass the tests.

---

## 1. Anthropic API key (required for AI answers)

The only thing you truly need for live answers.

```bash
# .env.local
ANTHROPIC_API_KEY=sk-ant-...
STUDYCITE_MODEL=claude-opus-5   # optional; default is claude-opus-5
```

Get a key at <https://console.anthropic.com/>. Without it, chat and flashcards return a friendly "no API key" notice, and `npm run eval` skips. Everything else (upload, retrieval, UI, `npm test`) works regardless.

Alternative models: set `STUDYCITE_MODEL` to `claude-sonnet-5` (cheaper/faster) or `claude-haiku-4-5` (cheapest). The cost estimator in `src/lib/usage.ts` knows these; add a row there for any other model.

---

## Transcription

**What's stubbed:** turning an uploaded video into segment-level timestamped text requires an ASR (speech-to-text) service, which needs its own key. The default `TRANSCRIPTION_PROVIDER=stub`:

- **Uses a transcript you supply** if the upload includes one. The upload API accepts an optional `transcript` form field: a JSON array of `{ "start": <sec>, "end": <sec>, "text": "..." }` segments. `samples/lecture.transcript.json` is a ready example — upload any video with that JSON and citations resolve to real timestamps.
- **Otherwise returns a clearly-labeled placeholder transcript**, so the whole citation → timestamp → video-seek flow is demoable with no ASR at all.

**To enable real transcription:** implement `HostedTranscriptionProvider.transcribe()` in [`src/lib/transcription.ts`](src/lib/transcription.ts) against your ASR of choice, then set `TRANSCRIPTION_PROVIDER=<yourprovider>` and `TRANSCRIPTION_API_KEY`. Sketch (Deepgram-style):

```ts
// in HostedTranscriptionProvider.transcribe()
const res = await fetch("https://api.deepgram.com/v1/listen?punctuate=true&utterances=true", {
  method: "POST",
  headers: { Authorization: `Token ${process.env.TRANSCRIPTION_API_KEY}` },
  body: /* the audio/video bytes */,
});
const json = await res.json();
return json.results.utterances.map((u) => ({ start: u.start, end: u.end, text: u.transcript }));
```

The `TranscriptionProvider` interface is the only contract; callers don't change. Also note: the local/dev upload path keeps the video in the browser (object URL) for playback and only persists the transcript server-side — for a real deploy, store the video too (see Storage).

---

## Embeddings / retrieval

**What's stubbed:** hosted vector search. The default `EMBEDDING_PROVIDER=local` uses **BM25** ([`src/lib/retrieval.ts`](src/lib/retrieval.ts)) — no key, offline, deterministic, and genuinely strong for keyword-heavy study material. You do **not** need to change this for the app to work at scale; chunking + BM25 retrieval is fully functional.

**To use hosted embeddings** (e.g. for semantic recall on paraphrased questions): implement `HostedEmbeddingRetriever.retrieve()` in [`src/lib/embeddings.ts`](src/lib/embeddings.ts), set `EMBEDDING_PROVIDER=voyage` and `VOYAGE_API_KEY`. It must return a ranked `Chunk[]` — the same shape BM25 returns — so nothing downstream changes, and citations still resolve because each chunk already carries its page/timestamp metadata.

Recommended shape: embed chunks at upload time, store vectors (see Storage), and at query time embed the question and cosine-rank. For a portfolio project, BM25 is perfectly defensible; add embeddings only if you want to show the upgrade.

---

## Storage

**What's stubbed:** production persistence. The default `STORAGE_PROVIDER=local` writes source metadata to `./.studycite-store/sources.json` on disk ([`src/lib/store.ts`](src/lib/store.ts)). Great for dev and a single-user demo; not suitable for multi-user or serverless (no shared disk, wiped between deploys).

**To go production:** implement the `StoreProvider` interface against a database + blob store. Two common paths:

### Option A — Supabase (Postgres + Storage)

1. Create a project at <https://supabase.com>, get the project URL + service key.
2. `npm install @supabase/supabase-js`.
3. Create a `sources` table (columns mirroring `SourceDoc`: `id`, `kind`, `title`, `page_count`, `transcript_text`, `segments jsonb`, …) and a Storage bucket for PDF/video bytes.
4. Implement a `SupabaseStore implements StoreProvider` in `src/lib/store.ts` (put/get/list/delete), storing large bytes in the bucket and metadata in the table.
5. Set `STORAGE_PROVIDER=supabase` and add `SUPABASE_URL` / `SUPABASE_SERVICE_KEY` to `.env.local`.

### Option B — AWS S3 + DynamoDB

Store PDF/video bytes in S3, source metadata in a DynamoDB table keyed by `id`. Implement `S3DynamoStore implements StoreProvider`. (Given a serverless background, this pairs naturally with deploying the API routes to Lambda.)

Whichever you pick, `getStore()` in `src/lib/store.ts` is the single switch point — add your class and a `case` for its `STORAGE_PROVIDER` value. The rest of the app is unchanged.

---

## Deploying

- **Vercel (simplest):** push to GitHub → import → set `ANTHROPIC_API_KEY` (and any provider vars above) in Project Settings → Environment Variables. Wire up Storage first if you need persistence across requests/deploys.
- The `.npmrc` in the repo pins the public npm registry so `npm install` works on any machine (this repo was created on one configured for a private registry).

---

## Placeholder checklist

| Placeholder | Default (works now) | To upgrade |
|---|---|---|
| Anthropic API key | none — AI features show a notice | set `ANTHROPIC_API_KEY` |
| Video transcription | stub (uses provided transcript, else placeholder) | implement `HostedTranscriptionProvider` |
| Embeddings | local BM25 | implement `HostedEmbeddingRetriever` |
| Storage | local disk JSON | implement `StoreProvider` (Supabase / S3+Dynamo) |
| Video blob storage | client object URL (dev) | store bytes in your blob store |

Every one of these has a clean interface seam and a documented default, so you can ship the app today and upgrade any piece independently.
