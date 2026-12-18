"use client";

import { useEffect, useRef } from "react";
import { AudioLines, Clock3, Image as ImageIcon, Quote, Video } from "lucide-react";
import { mediaContentUrl } from "@/lib/api";
import { formatTimestamp } from "@/lib/format";
import type { Citation, MediaFile } from "@/lib/types";

function timeLabel(seconds: number | null, isImage: boolean) {
  return formatTimestamp(seconds) ?? (isImage ? "Image detail" : "Time unavailable");
}

function evidenceLabel(kind: string, mediaKind?: MediaFile["kind"]) {
  if (kind === "image_description") return "Image description";
  if (kind === "video_frame") return "Video frame description";
  if (kind === "transcript") return mediaKind === "video" ? "Video audio transcript" : "Audio transcript";
  return "Extracted detail";
}

function KindIcon({ kind }: { kind?: MediaFile["kind"] }) {
  if (kind === "image") return <ImageIcon className="size-4" />;
  if (kind === "video") return <Video className="size-4" />;
  return <AudioLines className="size-4" />;
}

type Props = { citation: Citation | null; files: MediaFile[]; workspace: string };

export function EvidencePanel({ citation, files, workspace }: Props) {
  const mediaFile = citation ? files.find((file) => file.id === citation.mediaId) : undefined;
  const isImage = mediaFile?.kind === "image";
  const videoPlayer = useRef<HTMLVideoElement>(null);
  const audioPlayer = useRef<HTMLAudioElement>(null);
  const source = citation && workspace ? mediaContentUrl(workspace, citation.mediaId) : "";

  // jump the player to the cited moment (only works while the original still exists)
  useEffect(() => {
    const player = videoPlayer.current || audioPlayer.current;
    if (player && citation?.start != null) {
      player.currentTime = citation.start;
      void player.play().catch(() => undefined);
    }
  }, [citation]);

  return (
    <div className="flex h-full w-full flex-col bg-surface">
      <div className="flex h-[60px] shrink-0 items-center border-b pl-5 pr-14">
        <div>
          <h2 className="text-sm font-semibold">Evidence</h2>
          <p className="text-xs text-muted-foreground">The source behind the answer</p>
        </div>
      </div>

      {!citation ? (
        <div className="flex flex-1 flex-col items-center justify-center px-8 text-center">
          <span className="mb-3 flex size-11 items-center justify-center rounded-2xl bg-sage-100 text-sage-700"><Quote className="size-5" /></span>
          <p className="text-sm font-medium">Pick a source to inspect</p>
          <p className="mt-1.5 max-w-[240px] text-[13px] leading-relaxed text-muted-foreground">
            Click a numbered citation in an answer to see the stored text and where it came from.
          </p>
        </div>
      ) : (
        <div key={`${citation.mediaId}-${citation.index}`} className="min-h-0 flex-1 overflow-y-auto p-4 animate-in fade-in duration-300">
          <div className="mb-3 flex items-center gap-2.5">
            <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-sage-100 text-sage-700"><KindIcon kind={mediaFile?.kind} /></span>
            <div className="min-w-0 flex-1">
              <p className="truncate text-[13px] font-medium" title={citation.filename}>{citation.filename}</p>
              <p className="text-[11px] text-muted-foreground">{evidenceLabel(citation.kind, mediaFile?.kind)}</p>
            </div>
            <span className="tabular flex size-6 shrink-0 items-center justify-center rounded-md bg-sage-100 text-xs font-semibold text-sage-700">{citation.index}</span>
          </div>

          <div className="overflow-hidden rounded-xl border bg-background">
            {mediaFile?.originalAvailable === false ? (
              <div className="flex h-28 flex-col items-center justify-center gap-1 px-5 text-center text-xs text-muted-foreground">
                <span className="font-medium text-foreground">Original removed after processing</span>
                <span>The stored text and time stay available below.</span>
              </div>
            ) : mediaFile?.kind === "image" ? (
              // served straight from our api, next/image would add nothing here
              // eslint-disable-next-line @next/next/no-img-element
              <img src={source} alt={citation.filename} className="max-h-[260px] w-full bg-black object-contain" />
            ) : mediaFile?.kind === "video" ? (
              <video ref={videoPlayer} src={source} controls className="max-h-[260px] w-full bg-black" />
            ) : mediaFile?.kind === "audio" ? (
              <div className="p-3"><audio ref={audioPlayer} src={source} controls className="w-full" /></div>
            ) : (
              <div className="flex h-28 items-center justify-center text-xs text-muted-foreground">Preview unavailable</div>
            )}
          </div>

          <div className="mt-3 flex items-center gap-1.5 text-muted-foreground">
            <Clock3 className="size-3.5" />
            <span className="tabular font-mono text-xs">
              {timeLabel(citation.start, isImage)}
              {citation.end != null && ` – ${timeLabel(citation.end, isImage)}`}
            </span>
          </div>

          <blockquote className="mt-3 rounded-xl border bg-background p-4 text-[13px] leading-relaxed text-foreground/85">{citation.text}</blockquote>
        </div>
      )}
    </div>
  );
}
