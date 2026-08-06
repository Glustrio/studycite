"use client";

// Video viewer: plays the uploaded video and seeks to a cited timestamp when a
// transcript (char) citation is activated.

import { useEffect, useRef } from "react";
import type { ClientCitation } from "./types";
import { formatTimestamp } from "@/lib/transcript";

interface Props {
  url?: string;
  title: string;
  citation?: ClientCitation | null;
}

export default function VideoViewer({ url, title, citation }: Props) {
  const videoRef = useRef<HTMLVideoElement>(null);

  useEffect(() => {
    if (
      citation &&
      citation.location.type === "char" &&
      videoRef.current
    ) {
      const t = citation.location.startTime;
      videoRef.current.currentTime = t;
      videoRef.current.play().catch(() => {
        /* autoplay may be blocked; user can press play */
      });
    }
  }, [citation]);

  return (
    <div className="viewer">
      {url ? (
        <video ref={videoRef} controls src={url} />
      ) : (
        <div className="notice info">
          No local video attached. This source was uploaded with a transcript
          only, so timestamps are shown but there is no player. Re-upload the
          video file to enable playback.
        </div>
      )}
      {citation && citation.location.type === "char" && (
        <div className="transcript-cite">
          <div className="muted" style={{ marginBottom: 4 }}>
            {title} · jump to {formatTimestamp(citation.location.startTime)}
          </div>
          “{citation.citedText}”
        </div>
      )}
    </div>
  );
}
