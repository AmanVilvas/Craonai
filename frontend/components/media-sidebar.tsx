"use client";

import { useRef } from "react";
import { AudioLines, Check, FileVideo2, Image as ImageIcon, LoaderCircle, MessageSquarePlus, Plus, Sparkles, UploadCloud, X } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Separator } from "@/components/ui/separator";
import { plural } from "@/lib/format";
import type { Conversation, MediaFile } from "@/lib/types";

type Props = {
  files: MediaFile[];
  conversations: Conversation[];
  conversationId: string;
  conversationMediaIds: string[];
  pendingUploadIds: string[];
  busy: boolean;
  aiConsent: boolean;
  onConsentChange: (value: boolean) => void;
  onUpload: (files: FileList | null) => void;
  onNewChat: () => void;
  onStartNewChatWithUploads: () => void;
  onOpenConversation: (id: string) => void;
  onToggleMedia: (id: string, selected: boolean) => void;
  onSelectAll: () => void;
  onClearSelection: () => void;
  onAddUploadsToChat: () => void;
  onDismissUploads: () => void;
};

function FileGlyph({ kind }: { kind: MediaFile["kind"] }) {
  if (kind === "image") return <ImageIcon className="size-4" />;
  if (kind === "video") return <FileVideo2 className="size-4" />;
  return <AudioLines className="size-4" />;
}

export function MediaSidebar({
  files, conversations, conversationId, conversationMediaIds, pendingUploadIds, busy, aiConsent,
  onConsentChange, onUpload, onNewChat, onStartNewChatWithUploads, onOpenConversation,
  onToggleMedia, onSelectAll, onClearSelection, onAddUploadsToChat, onDismissUploads,
}: Props) {
  const input = useRef<HTMLInputElement>(null);
  const openFilePicker = () => input.current?.click();
  const readyCount = files.filter((file) => file.status === "ready").length;
  const pendingCount = files.filter((file) => pendingUploadIds.includes(file.id)).length;
  const selectedCount = conversationMediaIds.length;

  return (
    <aside className="flex h-[150px] w-full shrink-0 flex-col border-b bg-[#fbfaf8] px-3 py-2.5 md:h-full md:w-[270px] md:border-b-0 md:border-r md:px-4 md:py-5">
      <a href="#" className="mb-5 hidden items-center gap-2.5 px-1 text-[15px] font-semibold tracking-tight md:flex">
        <span className="flex size-8 items-center justify-center rounded-xl bg-[#283c31] text-white"><Sparkles className="size-4" /></span>
        Stillroom
      </a>

      <div className="mb-2 flex items-center justify-between px-1 md:mb-3">
        <div>
          <p className="hidden text-xs font-semibold uppercase tracking-[0.12em] text-muted-foreground md:block">Workspace</p>
          <p className="text-xs font-medium md:mt-1 md:text-sm">Media library</p>
        </div>
        <Badge variant="secondary" className="rounded-md font-medium">{readyCount} ready</Badge>
      </div>

      <Button variant="outline" className="mb-1 h-8 w-full justify-start gap-2 bg-white md:mb-3 md:h-9" onClick={onNewChat} disabled={busy}>
        <MessageSquarePlus className="size-4" /> New chat
      </Button>

      <section className="mb-3 hidden min-h-0 md:flex md:flex-col">
        <div className="mb-1 flex items-center justify-between px-1">
          <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">Chats</p>
          <span className="text-[10px] text-muted-foreground">{conversations.length}</span>
        </div>
        <div className="max-h-32 space-y-0.5 overflow-y-auto pr-1">
          {conversations.map((conversation) => (
            <button
              key={conversation.id}
              onClick={() => onOpenConversation(conversation.id)}
              disabled={busy}
              className={`w-full truncate rounded-lg px-2.5 py-2 text-left text-xs hover:bg-white disabled:opacity-50 ${conversation.id === conversationId ? "bg-white font-medium text-[#283c31] shadow-sm" : "text-muted-foreground"}`}
              title={conversation.title || "New chat"}
            >
              {conversation.title || "New chat"}
            </button>
          ))}
          {!conversations.length && <p className="px-2.5 py-2 text-[11px] text-muted-foreground">Your conversations will appear here.</p>}
        </div>
      </section>

      {/* hidden real file input, the buttons below just click it */}
      <input
        ref={input}
        type="file"
        multiple
        accept="image/*,video/*,audio/*"
        className="hidden"
        disabled={busy}
        onChange={(event) => {
          onUpload(event.currentTarget.files);
          event.currentTarget.value = ""; // so picking the same file again still fires onChange
        }}
      />
      <Button className="h-8 w-full justify-start gap-2 bg-[#283c31] text-white hover:bg-[#354d40] md:h-9" onClick={openFilePicker} disabled={busy}>
        {busy ? <LoaderCircle className="size-4 animate-spin" /> : <Plus className="size-4" />}
        Add media files
      </Button>

      <label className="mt-1 flex cursor-pointer items-center gap-2 rounded-lg border border-dashed bg-white px-2.5 py-1.5 text-[10px] leading-snug text-muted-foreground hover:bg-[#f7f6f2] md:mt-2 md:items-start md:gap-2.5 md:px-3 md:py-2.5 md:text-[11px] md:leading-relaxed">
        <Checkbox checked={aiConsent} onCheckedChange={(value) => onConsentChange(value === true)} className="shrink-0 md:mt-0.5" />
        <span>I agree to send selected media to Vercel AI Gateway for analysis. Originals are deleted after successful processing.</span>
      </label>

      {/* fresh uploads arent added to any chat automatically, user decides where they go */}
      {!!pendingCount && <div className="mt-2 hidden rounded-lg border border-[#dce4d9] bg-[#f3f6f0] p-2.5 md:block">
        <div className="flex items-start justify-between gap-2">
          <p className="text-[11px] font-medium">{plural(pendingCount, "new file")} ready to assign</p>
          <button aria-label="Dismiss upload prompt" onClick={onDismissUploads} className="text-muted-foreground hover:text-foreground"><X className="size-3.5" /></button>
        </div>
        <p className="mt-1 text-[10px] leading-relaxed text-muted-foreground">Uploads stay out of this chat until you choose where to use them.</p>
        <div className="mt-2 flex gap-1.5">
          <Button size="sm" variant="outline" className="h-7 flex-1 px-2 text-[10px]" onClick={onAddUploadsToChat} disabled={busy}>Add to this chat</Button>
          <Button size="sm" className="h-7 flex-1 bg-[#283c31] px-2 text-[10px] text-white hover:bg-[#354d40]" onClick={onStartNewChatWithUploads} disabled={busy}>Start new chat</Button>
        </div>
      </div>}

      <Separator className="my-3 hidden md:block" />
      <div className="mb-1 hidden items-center justify-between px-1 md:flex">
        <p className="text-[10px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">Your files · {selectedCount} in this chat</p>
        <span className="flex gap-1">
          <button onClick={onSelectAll} disabled={busy || readyCount === 0} className="text-[10px] text-[#526355] hover:underline disabled:opacity-50">All</button>
          <span className="text-[10px] text-muted-foreground">/</span>
          <button onClick={onClearSelection} disabled={busy || selectedCount === 0} className="text-[10px] text-[#526355] hover:underline disabled:opacity-50">Clear</button>
        </span>
      </div>
      <div className="hidden min-h-0 flex-1 space-y-0.5 overflow-y-auto pr-1 md:block">
        {files.map((file) => (
          <label key={file.id} className="group flex cursor-pointer items-center gap-2 rounded-lg px-1.5 py-2 hover:bg-white">
            <Checkbox
              checked={conversationMediaIds.includes(file.id)}
              disabled={busy || file.status !== "ready"}
              onCheckedChange={(value) => onToggleMedia(file.id, value === true)}
              aria-label={`Use ${file.filename} in this chat`}
            />
            <span className="flex size-7 shrink-0 items-center justify-center rounded-lg bg-[#eeede8] text-[#59675e]"><FileGlyph kind={file.kind} /></span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[11px] font-medium" title={file.filename}>{file.filename}</span>
              <span className="mt-0.5 flex items-center gap-1 text-[10px] text-muted-foreground">
                {file.status === "ready" ? <Check className="size-3 text-emerald-600" /> : file.status === "processing" ? <LoaderCircle className="size-3 animate-spin" /> : null}
                {file.error ? "Needs attention" : file.status}
              </span>
            </span>
          </label>
        ))}
        {!files.length && <button onClick={openFilePicker} className="flex w-full flex-col items-center rounded-xl border border-dashed px-3 py-8 text-center text-xs text-muted-foreground hover:bg-white"><UploadCloud className="mb-2 size-5" />Add your first files</button>}
      </div>

      <div className="mt-3 hidden rounded-xl border bg-white p-3 md:block">
        <div className="flex items-center gap-2 text-xs font-medium"><span className="size-2 rounded-full bg-emerald-500" />Private by design</div>
        <p className="mt-1.5 text-[11px] leading-relaxed text-muted-foreground">Evidence is stored in your workspace. Originals are removed after successful processing, and analysis happens only after approval.</p>
      </div>
    </aside>
  );
}
