# StudyCite

**Study assistant that grounds every answer in an exact source citation.** Upload your PDFs and lecture videos, ask questions, and get answers where each claim links to precisely where it came from — the PDF page (with the cited text highlighted) or the video timestamp ("jump to 12:34"). If your materials don't contain the answer, StudyCite says so instead of guessing.

Built with Next.js + TypeScript and the Anthropic Messages API's **native citations**, so citations point at real source locations rather than a hand-rolled (and hallucination-prone) scheme.

> Status: runs end-to-end locally. AI answers require an `ANTHROPIC_API_KEY` (see [Setup](#setup)); everything else — upload, retrieval, the UI, and the full test suite — works without one.

---

## What it does

- **Cited Q&A over PDFs.** Answers stream token-by-token. Every grounded claim gets a clickable citation chip; click it to open the PDF at the right page with the cited span highlighted. Uncited claims are visually flagged.
- **Lecture videos.** Uploaded videos are transcribed to a timestamped transcript, which becomes a citable source. Citations into it render as jump-to-timestamp links that seek the embedded player.
- **Scales past the context window.** Small material is sent to the model directly (best citation fidelity). Large material is chunked — *preserving page/timestamp metadata on every chunk* — and only the top-k relevant chunks are retrieved per question, so citations still resolve to the original location.
- **Flashcards.** Generate study cards from your materials; each card links back to the source page or timestamp it was drawn from.
- **Cost-aware.** Per-request token usage and estimated cost are logged and shown in the UI.

## Architecture

```
Browser (Next.js React)
  ├─ Upload panel ──────────► POST /api/upload  ─► store (PDF base64 | transcript)
  ├─ Chat (SSE reader) ─────► POST /api/chat    ─► planMaterials() → askWithCitations()
  │                                                 │
  │                                                 ├─ direct mode: whole sources as
  │                                                 │   citation-enabled document blocks
  │                                                 └─ chunked mode: BM25-retrieved chunks
  │                                                     (page/timestamp metadata preserved)
  ├─ PDF viewer (PDF.js) ◄── citation (page + citedText) → render page + highlight span
  ├─ Video player ◄───────── citation (char → timestamp) → seek to time
  └─ Flashcards ────────────► POST /api/flashcards
```

**Citation flow (the core):** documents are sent to the model as `document` content blocks with `citations: {enabled: true}`. The model's response streams back `citations_delta` events carrying `page_location` (PDFs) or `char_location` (transcripts). We map each citation's `document_index` back to the source we sent, resolve `char_location` offsets to timestamps via the transcript's segment offsets, and hand the frontend an exact location to open. See [`src/lib/citations.ts`](src/lib/citations.ts) and [`src/lib/documents.ts`](src/lib/documents.ts).

### Key modules

| Path | Responsibility |
|---|---|
| `src/lib/transcript.ts` | Flatten transcript segments to citable text; map char offsets ↔ timestamps |
| `src/lib/chunk.ts` | Chunk PDFs/transcripts **preserving** page/timestamp metadata |
| `src/lib/retrieval.ts` | Local BM25 retrieval (no key, offline, deterministic) |
| `src/lib/documents.ts` | Build citation-enabled document blocks + per-citation resolvers |
| `src/lib/citations.ts` | Parse API citation blocks → exact `Citation` locations |
| `src/lib/anthropic.ts` | Streaming, citation-enabled Q&A; refusal + no-key handling; usage logging |
| `src/lib/materials.ts` | Decide direct-vs-chunked and retrieve top-k |
| `src/lib/flashcards.ts` | Generate cited flashcards (works around citations ⊄ structured-outputs) |
| `src/lib/usage.ts` | Token → USD cost estimation + session tracking |
| `src/app/components/PdfViewer.tsx` | PDF.js render + cited-span highlight |
| `src/app/components/VideoViewer.tsx` | Video player + timestamp seek |

## Setup

```bash
# 1. Install (uses the public npm registry — see .npmrc)
npm install

# 2. Configure your key
cp .env.example .env.local
#   then edit .env.local and set ANTHROPIC_API_KEY=sk-ant-...

# 3. Generate sample materials (a known-content PDF + a transcript)
npm run gen:samples

# 4. Run
npm run dev
#   open http://localhost:3000, upload samples/cell-biology.pdf, and ask
#   "What is the powerhouse of the cell?"
```

**One-command dev** (after `npm install` + `.env.local`): `npm run dev`.

Get an API key at <https://console.anthropic.com/>. Without a key the app still loads and the tests pass — chat just returns a friendly "no API key" notice. Anything requiring an external service (video transcription, hosted embeddings, production storage) is stubbed with a working default and documented in **[SETUP.md](SETUP.md)**.

## Scripts

| Command | What |
|---|---|
| `npm run dev` | Start the dev server |
| `npm run build` | Production build |
| `npm test` | Unit tests (51 tests, no API key needed) |
| `npm run eval` | Citation-accuracy eval against the sample PDF (needs a key; skips cleanly without one) |
| `npm run typecheck` | `tsc --noEmit` |
| `npm run gen:samples` | Regenerate `samples/cell-biology.pdf` + `samples/lecture.transcript.json` |

## Testing & evals — why this is the quality bar

A wrong citation is worse than no answer, so correctness here is enforced two ways:

- **Unit tests** (`npm test`) cover the citation-resolution logic directly — transcript char↔timestamp mapping, chunking-with-metadata, BM25 ranking, API-citation parsing, and flashcard parsing — all without an API key, so they run anywhere and gate every change.
- **Citation-accuracy eval** (`npm run eval`) asks questions whose answers live on known pages of the sample PDF and asserts the model cites the *correct* page — including a "not in the material" case that must produce *no* citation rather than a fabricated one.

## Deploy

Deploys to [Vercel](https://vercel.com) as a standard Next.js app: push to GitHub, import the repo, set `ANTHROPIC_API_KEY` in the project's environment variables. For persistent multi-user storage of uploads and transcripts, wire up a database + blob store per **[SETUP.md → Storage](SETUP.md#storage)** (the default local-disk store is dev-only).

## License

MIT — see [LICENSE](LICENSE).
