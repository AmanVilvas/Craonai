"use client";

import { useRef } from "react";
import {
  AudioLines,
  Check,
  CircleAlert,
  FileVideo2,
  Image as ImageIcon,
  LoaderCircle,
  MessageSquarePlus,
  Plus,
  Sparkles,
  UploadCloud,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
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

function FileStatus({ file }: { file: MediaFile }) {
  if (file.status === "processing") {
    return <span className="flex items-center gap-1 text-muted-foreground"><LoaderCircle className="size-3 animate-spin" />Processing</span>;
  }
  if (file.status === "error") {
    return <span className="flex items-center gap-1 text-destructive" title={file.error}><CircleAlert className="size-3" />Failed</span>;
  }
  return <span className="flex items-center gap-1 text-sage-600"><Check className="size-3" />Ready</span>;
}

function SectionHeading({ children, aside }: { children: React.ReactNode; aside?: React.ReactNode }) {
  return (
    <div className="mb-1.5 flex items-center justify-between px-1">
      <h2 className="text-xs font-medium text-muted-foreground">{children}</h2>
      {aside}
    </div>
  );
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
    <div className="flex h-full min-h-0 w-full flex-col bg-surface px-3 pb-3 pt-4">
      <div className="mb-4 flex items-center gap-2.5 px-1">
        <span className="flex size-8 items-center justify-center rounded-xl bg-primary text-primary-foreground">
          <Sparkles className="size-4" />
        </span>
        <span className="text-[15px] font-semibold tracking-tight">Stillroom</span>
      </div>

      <Button variant="outline" className="mb-4 h-9 w-full justify-start gap-2 bg-background" onClick={onNewChat} disabled={busy}>
        <MessageSquarePlus className="size-4" /> New chat
      </Button>

      <section className="mb-4 shrink-0">
        <SectionHeading aside={<span className="tabular text-xs text-muted-foreground">{conversations.length}</span>}>Chats</SectionHeading>
        <div className="max-h-36 space-y-0.5 overflow-y-auto">
          {conversations.map((conversation) => {
            const active = conversation.id === conversationId;
            return (
              <button
                key={conversation.id}
                onClick={() => onOpenConversation(conversation.id)}
                disabled={busy}
                aria-current={active ? "true" : undefined}
                title={conversation.title || "New chat"}
                className={`w-full truncate rounded-lg px-2.5 py-1.5 text-left text-[13px] transition-colors disabled:opacity-50 ${
                  active ? "bg-background font-medium text-primary shadow-[0_1px_2px_rgb(40_60_49/0.08)] ring-1 ring-border" : "text-muted-foreground hover:bg-sage-100 hover:text-foreground"
                }`}
              >
                {conversation.title || "New chat"}
              </button>
            );
          })}
          {!conversations.length && <p className="px-2.5 py-1.5 text-xs text-muted-foreground">Your chats will show up here.</p>}
        </div>
      </section>

      <section className="flex min-h-0 flex-1 flex-col">
        <SectionHeading
          aside={
            <span className="flex items-center gap-1.5 text-xs">
              <button onClick={onSelectAll} disabled={busy || readyCount === 0} className="text-sage-600 hover:underline disabled:opacity-40 disabled:no-underline">All</button>
              <span className="text-border">|</span>
              <button onClick={onClearSelection} disabled={busy || selectedCount === 0} className="text-sage-600 hover:underline disabled:opacity-40 disabled:no-underline">None</button>
            </span>
          }
        >
          Library · <span className="tabular">{selectedCount}</span> in this chat
        </SectionHeading>

        {/* hidden real file input, the buttons just click it */}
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

        <div className="min-h-0 flex-1 space-y-0.5 overflow-y-auto">
          {files.map((file) => (
            <label key={file.id} className="flex cursor-pointer items-center gap-2.5 rounded-lg px-1.5 py-1.5 transition-colors hover:bg-sage-100 has-[[data-disabled]]:cursor-default has-[[data-disabled]]:hover:bg-transparent">
              <Checkbox
                checked={conversationMediaIds.includes(file.id)}
                disabled={busy || file.status !== "ready"}
                onCheckedChange={(value) => onToggleMedia(file.id, value === true)}
                aria-label={`Use ${file.filename} in this chat`}
              />
              <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-sage-100 text-sage-700">
                <FileGlyph kind={file.kind} />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[13px] font-medium" title={file.filename}>{file.filename}</span>
                <span className="text-[11px]"><FileStatus file={file} /></span>
              </span>
            </label>
          ))}
          {!files.length && (
            <button onClick={openFilePicker} className="flex w-full flex-col items-center gap-1.5 rounded-xl border border-dashed border-sage-300 px-3 py-8 text-center text-[13px] text-muted-foreground transition-colors hover:border-sage-400 hover:bg-background">
              <UploadCloud className="size-5 text-sage-600" />
              Add your first files
              <span className="text-[11px]">Images, video or audio</span>
            </button>
          )}
        </div>

        {/* fresh uploads arent added to any chat automatically, the user decides where they go */}
        {!!pendingCount && (
          <div className="mt-3 rounded-xl border border-sage-200 bg-sage-50 p-3">
            <div className="flex items-start justify-between gap-2">
              <p className="text-[13px] font-medium">{plural(pendingCount, "new file")} to place</p>
              <button aria-label="Dismiss upload prompt" onClick={onDismissUploads} className="rounded p-0.5 text-muted-foreground hover:text-foreground">
                <X className="size-3.5" />
              </button>
            </div>
            <p className="mt-1 text-xs text-muted-foreground">New uploads stay out of your chats until you choose.</p>
            <div className="mt-2.5 flex gap-1.5">
              <Button size="sm" variant="outline" className="h-8 flex-1 bg-background px-2 text-xs" onClick={onAddUploadsToChat} disabled={busy}>Add to this chat</Button>
              <Button size="sm" className="h-8 flex-1 px-2 text-xs" onClick={onStartNewChatWithUploads} disabled={busy}>New chat</Button>
            </div>
          </div>
        )}

        <div className="mt-3 shrink-0 space-y-2.5 border-t pt-3">
          <label className="flex cursor-pointer items-start gap-2.5 px-1 text-xs leading-relaxed text-muted-foreground">
            <Checkbox checked={aiConsent} onCheckedChange={(value) => onConsentChange(value === true)} className="mt-0.5 shrink-0" />
            <span>I agree to send selected media to Vercel AI Gateway for analysis. Originals are deleted after processing.</span>
          </label>
          <Button className="h-9 w-full gap-2" onClick={openFilePicker} disabled={busy}>
            {busy ? <LoaderCircle className="size-4 animate-spin" /> : <Plus className="size-4" />}
            Add media files
          </Button>
        </div>
      </section>
    </div>
  );
}
