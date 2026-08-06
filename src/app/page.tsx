"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type {
  AnswerSegment,
  ChatMessage,
  ClientCitation,
  SourceSummary,
} from "./components/types";
import AnswerView from "./components/AnswerView";
import PdfViewer from "./components/PdfViewer";
import VideoViewer from "./components/VideoViewer";
import { formatTimestamp } from "@/lib/transcript";

export default function Home() {
  const [sources, setSources] = useState<SourceSummary[]>([]);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [drag, setDrag] = useState(false);
  const [activeCitation, setActiveCitation] = useState<ClientCitation | null>(
    null,
  );
  const [viewerSourceId, setViewerSourceId] = useState<string | null>(null);
  const [totalCost, setTotalCost] = useState(0);
  const [flashcards, setFlashcards] = useState<
    { front: string; back: string; citation: ClientCitation }[] | null
  >(null);
  const [flashStatus, setFlashStatus] = useState<string>("");

  // Object URLs for local rendering/playback, keyed by source id.
  const objectUrls = useRef<Map<string, string>>(new Map());
  const messagesEndRef = useRef<HTMLDivElement>(null);

  // Load existing sources on mount.
  useEffect(() => {
    fetch("/api/upload")
      .then((r) => r.json())
      .then((list: SourceSummary[]) => {
        setSources(list);
        setSelected(new Set(list.map((s) => s.id)));
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  const upload = useCallback(async (files: FileList | File[]) => {
    for (const file of Array.from(files)) {
      const form = new FormData();
      form.append("file", file);
      // Keep an object URL for local rendering/playback.
      const objectUrl = URL.createObjectURL(file);
      try {
        const res = await fetch("/api/upload", { method: "POST", body: form });
        const data = await res.json();
        if (!res.ok) {
          alert(`Upload failed: ${data.error ?? "unknown error"}`);
          URL.revokeObjectURL(objectUrl);
          continue;
        }
        objectUrls.current.set(data.id, objectUrl);
        const summary: SourceSummary = {
          id: data.id,
          kind: data.kind,
          title: data.title,
          pageCount: data.pageCount,
          segmentCount: data.segmentCount,
          objectUrl,
        };
        setSources((prev) => [...prev, summary]);
        setSelected((prev) => new Set(prev).add(data.id));
      } catch (e) {
        alert(`Upload error: ${e instanceof Error ? e.message : e}`);
        URL.revokeObjectURL(objectUrl);
      }
    }
  }, []);

  const toggleSource = (id: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const openCitation = (c: ClientCitation) => {
    setActiveCitation(c);
    setViewerSourceId(c.sourceId);
  };

  const ask = useCallback(async () => {
    const question = input.trim();
    if (!question || busy) return;
    setInput("");
    setBusy(true);
    setFlashcards(null);

    setMessages((prev) => [
      ...prev,
      { role: "user", text: question },
      { role: "assistant", text: "", segments: [], streaming: true },
    ]);

    // Track streamed segments locally, then flush into the last message.
    const segments: AnswerSegment[] = [];
    let notice: ChatMessage["notice"] | undefined;
    let usage: ChatMessage["usage"] | undefined;

    const flush = (streaming: boolean) => {
      setMessages((prev) => {
        const copy = [...prev];
        const last = copy[copy.length - 1];
        if (last && last.role === "assistant") {
          copy[copy.length - 1] = {
            ...last,
            segments: [...segments],
            notice,
            usage,
            streaming,
          };
        }
        return copy;
      });
    };

    try {
      const res = await fetch("/api/chat", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          question,
          sourceIds: [...selected],
        }),
      });
      if (!res.body) throw new Error("No response stream");

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";

      // Ensure a current segment to append text to.
      const ensureSegment = (blockIndex: number): AnswerSegment => {
        let seg = segments[segments.length - 1];
        if (!seg || seg.blockIndex !== blockIndex || seg.citations.length > 0) {
          seg = { blockIndex, text: "", citations: [] };
          segments.push(seg);
        }
        return seg;
      };

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split("\n\n");
        buffer = lines.pop() ?? "";
        for (const line of lines) {
          const m = line.match(/^data: (.*)$/s);
          if (!m) continue;
          const ev = JSON.parse(m[1]);
          if (ev.type === "text") {
            const seg = ensureSegment(ev.blockIndex ?? 0);
            seg.text += ev.text;
            flush(true);
          } else if (ev.type === "citation" && ev.citation) {
            // Attach to the current segment for that block.
            const seg = ensureSegment(ev.blockIndex ?? 0);
            seg.citations.push(ev.citation as ClientCitation);
            flush(true);
          } else if (ev.type === "plan") {
            notice = {
              kind: "info",
              text:
                ev.mode === "chunked"
                  ? `Retrieval mode: searched ${ev.sourceCount} source(s), using ${ev.chunkCount} relevant excerpt(s).`
                  : `Reading ${ev.sourceCount} source(s) directly.`,
            };
            flush(true);
          } else if (ev.type === "no_key") {
            notice = { kind: "warn", text: ev.message };
            flush(true);
          } else if (ev.type === "refusal") {
            notice = { kind: "warn", text: ev.message };
            flush(true);
          } else if (ev.type === "error") {
            notice = { kind: "error", text: ev.message };
            flush(true);
          } else if (ev.type === "done") {
            usage = ev.usage;
            if (usage) setTotalCost((c) => c + usage!.costUsd);
          }
        }
      }
    } catch (e) {
      notice = {
        kind: "error",
        text: e instanceof Error ? e.message : "Request failed.",
      };
    } finally {
      flush(false);
      setBusy(false);
    }
  }, [input, busy, selected]);

  const makeFlashcards = useCallback(async () => {
    setBusy(true);
    setFlashStatus("Generating…");
    setFlashcards(null);
    try {
      const res = await fetch("/api/flashcards", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ sourceIds: [...selected] }),
      });
      const data = await res.json();
      if (data.status === "no_key") {
        setFlashStatus(data.message ?? "No API key configured.");
      } else if (data.status === "error") {
        setFlashStatus(data.message ?? "Failed to generate flashcards.");
      } else {
        setFlashcards(data.cards ?? []);
        setFlashStatus(
          `${data.cards?.length ?? 0} cards` +
            (data.hadUnparsed ? " (some output could not be parsed)" : ""),
        );
      }
    } catch (e) {
      setFlashStatus(e instanceof Error ? e.message : "Failed.");
    } finally {
      setBusy(false);
    }
  }, [selected]);

  const viewerSource = sources.find((s) => s.id === viewerSourceId) ?? null;

  return (
    <div className="app">
      <div className="topbar">
        <h1>StudyCite</h1>
        <span className="tag">
          answers grounded in exact citations — PDF page + highlight, or video
          timestamp
        </span>
        <span className="cost">session ≈ ${totalCost.toFixed(4)}</span>
      </div>

      {/* Sources sidebar */}
      <div className="panel">
        <h2>Materials</h2>
        <div
          className={`dropzone ${drag ? "drag" : ""}`}
          onDragOver={(e) => {
            e.preventDefault();
            setDrag(true);
          }}
          onDragLeave={() => setDrag(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDrag(false);
            if (e.dataTransfer.files.length) upload(e.dataTransfer.files);
          }}
        >
          Drag & drop, or{" "}
          <label>
            browse
            <input
              type="file"
              accept=".pdf,video/*"
              multiple
              onChange={(e) => e.target.files && upload(e.target.files)}
            />
          </label>
          <div style={{ fontSize: 12, marginTop: 6 }}>PDF or video</div>
        </div>

        {sources.length === 0 && (
          <div className="muted" style={{ fontSize: 13 }}>
            No materials yet. Upload a PDF or lecture video to begin.
          </div>
        )}
        {sources.map((s) => (
          <div
            key={s.id}
            className={`source ${selected.has(s.id) ? "active" : ""}`}
          >
            <input
              type="checkbox"
              checked={selected.has(s.id)}
              onChange={() => toggleSource(s.id)}
            />
            <span className="kind">{s.kind}</span>
            <span
              className="title"
              onClick={() => setViewerSourceId(s.id)}
              title="Open in viewer"
              style={{ cursor: "pointer" }}
            >
              {s.title}
            </span>
          </div>
        ))}

        <button
          className="btn secondary"
          style={{ width: "100%", marginTop: 12, height: 36 }}
          onClick={makeFlashcards}
          disabled={busy || selected.size === 0}
        >
          Generate flashcards
        </button>
        {flashStatus && (
          <div className="muted" style={{ fontSize: 12, marginTop: 6 }}>
            {flashStatus}
          </div>
        )}
        {flashcards && (
          <div className="flashcards">
            {flashcards.map((c, i) => (
              <div className="card" key={i}>
                <div className="front">{c.front}</div>
                <div className="back">{c.back}</div>
                <div className="cite">
                  <span
                    className="citation-chip"
                    onClick={() => openCitation(c.citation)}
                  >
                    {c.citation.location.type === "page"
                      ? `${c.citation.sourceTitle} p.${c.citation.location.startPage}`
                      : `${c.citation.sourceTitle} ${formatTimestamp(
                          c.citation.location.startTime,
                        )}`}
                  </span>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Chat */}
      <div className="panel">
        <div className="chat">
          <div className="messages">
            {messages.length === 0 && (
              <div className="muted" style={{ fontSize: 13.5 }}>
                Ask a question about your materials. Every claim in the answer
                will link to its exact source — click a citation to open the PDF
                page (highlighted) or jump to the video timestamp.
              </div>
            )}
            {messages.map((m, i) => (
              <div className={`msg ${m.role}`} key={i}>
                <div className="role">{m.role}</div>
                {m.role === "user" ? (
                  <div className="bubble">{m.text}</div>
                ) : (
                  <>
                    {m.notice && (
                      <div className={`notice ${m.notice.kind}`}>
                        {m.notice.text}
                      </div>
                    )}
                    <AnswerView
                      segments={m.segments ?? []}
                      streaming={m.streaming}
                      onCitationClick={openCitation}
                    />
                    {m.usage && (
                      <div
                        className="muted"
                        style={{ fontSize: 11, marginTop: 6 }}
                      >
                        {m.usage.inputTokens} in / {m.usage.outputTokens} out ·
                        ≈${m.usage.costUsd.toFixed(5)}
                      </div>
                    )}
                  </>
                )}
              </div>
            ))}
            <div ref={messagesEndRef} />
          </div>
          <div className="composer">
            <textarea
              value={input}
              placeholder="Ask about your materials…"
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  ask();
                }
              }}
            />
            <button className="btn" onClick={ask} disabled={busy || !input.trim()}>
              {busy ? <span className="spinner" /> : "Ask"}
            </button>
          </div>
        </div>
      </div>

      {/* Viewer */}
      <div className="panel">
        <h2>Source</h2>
        {!viewerSource && (
          <div className="empty">
            Click a citation or a source title to open it here.
          </div>
        )}
        {viewerSource?.kind === "pdf" && viewerSource.objectUrl && (
          <PdfViewer url={viewerSource.objectUrl} citation={activeCitation} />
        )}
        {viewerSource?.kind === "pdf" && !viewerSource.objectUrl && (
          <div className="notice info">
            This PDF was loaded from a previous session, so its bytes aren&apos;t
            available in the browser for rendering. Re-upload it to view pages +
            highlights. (Citations still resolve to page numbers.)
          </div>
        )}
        {viewerSource?.kind === "video" && (
          <VideoViewer
            url={viewerSource.objectUrl}
            title={viewerSource.title}
            citation={activeCitation}
          />
        )}
      </div>
    </div>
  );
}
