"use client";

import { useEffect, useRef } from "react";
import { AudioLines, Clock3, FileText, Image as ImageIcon, Video } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Separator } from "@/components/ui/separator";
import { mediaContentUrl } from "@/lib/api";
import { formatTimestamp } from "@/lib/format";
import type { Citation, MediaFile } from "@/lib/types";

function timeLabel(seconds: number | null, isImage: boolean) {
  return formatTimestamp(seconds) ?? (isImage ? "Image detail" : "Timestamp unavailable");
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
    <aside className="flex h-full w-[320px] shrink-0 flex-col border-l bg-[#fbfaf8]">
      <div className="flex h-[72px] shrink-0 items-center justify-between border-b px-5">
        <div>
          <h2 className="text-sm font-semibold">Evidence</h2>
          <p className="mt-0.5 text-xs text-muted-foreground">Sources behind the answer</p>
        </div>
        <FileText className="size-4 text-muted-foreground" />
      </div>

      {!citation ? (
        <div className="flex flex-1 flex-col items-center justify-center px-8 text-center">
          <span className="mb-3 flex size-11 items-center justify-center rounded-2xl border bg-white text-muted-foreground"><Clock3 className="size-5" /></span>
          <p className="text-sm font-medium">Evidence appears here</p>
          <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">Ask a question, then select one of its citations to inspect the stored evidence and timestamp.</p>
        </div>
      ) : (
        <div className="min-h-0 flex-1 overflow-y-auto p-4">
          <div className="mb-3 flex items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-2 text-xs font-medium">
              <span className="flex size-7 shrink-0 items-center justify-center rounded-lg bg-[#eeede8] text-[#59675e]"><KindIcon kind={mediaFile?.kind} /></span>
              <span className="truncate">{citation.filename}</span>
            </div>
            <Badge variant="outline" className="shrink-0 rounded-md text-[10px]">[{citation.index}]</Badge>
          </div>

          <div className="overflow-hidden rounded-xl border bg-black">
            {mediaFile?.originalAvailable === false ? (
              <div className="flex h-32 flex-col items-center justify-center gap-1 bg-[#f7f6f2] px-5 text-center text-xs text-muted-foreground">
                <span className="font-medium">Original removed after processing</span>
                <span>Stored extraction and timestamps remain available below.</span>
              </div>
            ) : mediaFile?.kind === "image" ? (
              // served straight from our api, next/image would add nothing here
              // eslint-disable-next-line @next/next/no-img-element
              <img src={source} alt={citation.filename} className="max-h-[240px] w-full object-contain" />
            ) : mediaFile?.kind === "video" ? (
              <video ref={videoPlayer} src={source} controls className="max-h-[240px] w-full" />
            ) : mediaFile?.kind === "audio" ? (
              <div className="bg-white p-3"><audio ref={audioPlayer} src={source} controls className="w-full" /></div>
            ) : (
              <div className="flex h-32 items-center justify-center text-xs text-white/60">Original media preview unavailable</div>
            )}
          </div>

          <div className="mt-3 flex items-center gap-1.5 text-xs text-muted-foreground">
            <Clock3 className="size-3.5" />
            {timeLabel(citation.start, isImage)}
            {citation.end != null && ` – ${timeLabel(citation.end, isImage)}`}
          </div>
          <Separator className="my-4" />
          <p className="mb-2 text-[10px] font-semibold uppercase tracking-[0.13em] text-muted-foreground">{evidenceLabel(citation.kind, mediaFile?.kind)}</p>
          <blockquote className="rounded-xl border bg-white p-3.5 text-xs leading-relaxed text-[#454b45]">{citation.text}</blockquote>
          <div className="mt-4 rounded-xl border border-[#dce4d9] bg-[#f3f6f0] p-3 text-[11px] leading-relaxed text-[#5a6859]">
            This source was retrieved from your processed media and attached to the answer as evidence.
          </div>
        </div>
      )}
    </aside>
  );
}
