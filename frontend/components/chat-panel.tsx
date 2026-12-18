"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { ArrowUp, AudioLines, Image as ImageIcon, LoaderCircle, Sparkles, Video } from "lucide-react";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { formatTimestamp, plural } from "@/lib/format";
import type { ChatMessage, Citation, MediaFile } from "@/lib/types";

const SUGGESTIONS = [
  { icon: Video, text: "Summarize the main moments across my videos" },
  { icon: ImageIcon, text: "What signs or labels are visible in my images?" },
  { icon: AudioLines, text: "What are the key points from my audio?" },
];

function citationTime(citation: Citation) {
  return formatTimestamp(citation.start) ?? (citation.kind === "image_description" ? "Image detail" : "Time unavailable");
}

type Props = {
  contextFiles: MediaFile[];
  conversationTitle: string;
  messages: ChatMessage[];
  busy: boolean;
  notice: string;
  onAsk: (question: string) => void;
  onRemoveContext: (id: string) => void;
  onCitationSelect: (citation: Citation) => void;
};

export function ChatPanel({ contextFiles, conversationTitle, messages, busy, notice, onAsk, onRemoveContext, onCitationSelect }: Props) {
  const [question, setQuestion] = useState("");
  const bottom = useRef<HTMLDivElement>(null);
  const readyCount = contextFiles.filter((file) => file.status === "ready").length;
  const canAsk = readyCount > 0 && !busy;

  // keep the newest message in view. block body on purpose, an effect must not return a promise
  useEffect(() => {
    bottom.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, busy]);

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!question.trim() || busy) return;
    onAsk(question);
    setQuestion("");
  }

  return (
    <section className="flex min-h-0 min-w-0 flex-1 flex-col bg-white">
      <header className="flex min-h-[72px] shrink-0 flex-col justify-center gap-2 border-b px-4 py-3 md:flex-row md:items-center md:justify-between md:px-7">
        <div className="min-w-0">
          <h1 className="truncate text-sm font-semibold">{conversationTitle}</h1>
          <div className="mt-1 flex min-h-5 flex-wrap items-center gap-1.5">
            {contextFiles.length ? (
              contextFiles.map((file) => (
                <span key={file.id} className="inline-flex max-w-[200px] items-center gap-1 rounded-full border bg-[#fbfaf8] py-0.5 pl-2 pr-1 text-[10px] text-[#526355]">
                  <span className="truncate">{file.filename}</span>
                  <button
                    aria-label={`Remove ${file.filename} from this chat`}
                    onClick={() => onRemoveContext(file.id)}
                    disabled={busy}
                    className="rounded-full p-0.5 hover:bg-[#e9eee7] disabled:opacity-50"
                  >
                    <span aria-hidden="true">×</span>
                  </button>
                </span>
              ))
            ) : (
              <p className="text-[10px] text-muted-foreground">Select files in the library to set this chat’s context.</p>
            )}
          </div>
        </div>
        <div className="shrink-0 rounded-full border bg-[#fbfaf8] px-3 py-1.5 text-xs text-muted-foreground">
          {plural(readyCount, "selected source")}
        </div>
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto px-6 py-8 lg:px-12">
        <div className="mx-auto flex min-h-full max-w-[760px] flex-col">
          {messages.length === 0 ? (
            <div className="my-auto py-12">
              <div className="mb-5 flex size-12 items-center justify-center rounded-2xl bg-[#eef1ec] text-[#49614f]"><Sparkles className="size-5" /></div>
              <p className="mb-2 text-xs font-semibold uppercase tracking-[0.16em] text-[#718273]">Your media, understood</p>
              <h2 className="max-w-xl text-3xl font-semibold leading-tight tracking-[-0.04em] sm:text-[38px]">Bring your files together. Find the details that matter.</h2>
              <p className="mt-3 max-w-lg text-sm leading-relaxed text-muted-foreground">Ask across photos, recordings, and video. Every answer comes with a source you can check.</p>
              <div className="mt-9 grid gap-2 sm:grid-cols-2">
                {SUGGESTIONS.map(({ icon: Icon, text }) => (
                  <button
                    key={text}
                    disabled={!canAsk}
                    onClick={() => onAsk(text)}
                    className="flex items-center gap-3 rounded-xl border bg-[#fbfaf8] p-3.5 text-left text-xs leading-relaxed hover:border-[#bdc9be] hover:bg-[#f6f7f3] disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    <Icon className="size-4 shrink-0 text-[#64776a]" />
                    {text}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <div className="space-y-8">
              {messages.map((message, messageIndex) => (
                <MessageRow key={`${messageIndex}-${message.role}`} message={message} onCitationSelect={onCitationSelect} />
              ))}
              {busy && (
                <div className="flex items-center gap-3 text-xs text-muted-foreground">
                  <LoaderCircle className="size-4 animate-spin" />Searching your media and checking the evidence…
                </div>
              )}
              <div ref={bottom} />
            </div>
          )}
        </div>
      </div>

      <div className="shrink-0 px-5 pb-5 pt-2 lg:px-10">
        {notice && <p role="status" className="mx-auto mb-2 max-w-[760px] text-xs text-destructive">{notice}</p>}
        <form onSubmit={submit} className="mx-auto flex max-w-[760px] items-end gap-2 rounded-2xl border bg-white p-2 shadow-[0_8px_30px_-18px_#24352844] focus-within:border-[#a8b5a7]">
          <Textarea
            value={question}
            onChange={(event) => setQuestion(event.target.value)}
            placeholder={readyCount ? "Ask anything about the selected files…" : "Select ready files for this chat to get started…"}
            rows={1}
            className="max-h-36 min-h-11 resize-none border-0 px-3 py-3 shadow-none focus-visible:ring-0"
            disabled={!canAsk}
            onKeyDown={(event) => {
              // enter sends, shift+enter makes a new line
              if (event.key === "Enter" && !event.shiftKey) {
                event.preventDefault();
                submit(event);
              }
            }}
          />
          <Button
            type="submit"
            size="icon"
            className="mb-0.5 size-9 shrink-0 rounded-xl bg-[#283c31] text-white hover:bg-[#354d40]"
            disabled={!question.trim() || !canAsk}
            aria-label="Send question"
          >
            {busy ? <LoaderCircle className="size-4 animate-spin" /> : <ArrowUp className="size-4" />}
          </Button>
        </form>
        <p className="mt-2 text-center text-[10px] text-muted-foreground">Answers are grounded in your files. Check the cited evidence for context.</p>
      </div>
    </section>
  );
}

function MessageRow({ message, onCitationSelect }: { message: ChatMessage; onCitationSelect: (citation: Citation) => void }) {
  const isAssistant = message.role === "assistant";
  return (
    <article className="flex gap-3.5">
      <Avatar className="mt-0.5 size-8 shrink-0">
        <AvatarFallback className={isAssistant ? "bg-[#e9eee7] text-[#49614f]" : "bg-[#eeeae2] text-[#625c51]"}>
          {isAssistant ? <Sparkles className="size-4" /> : "Y"}
        </AvatarFallback>
      </Avatar>
      <div className="min-w-0 flex-1">
        <div className="mb-2 text-xs font-semibold">{isAssistant ? "Stillroom" : "You"}</div>
        <p className="whitespace-pre-wrap text-sm leading-7 text-[#40443f]">{message.content}</p>
        {!!message.citations?.length && (
          <div className="mt-3 flex flex-wrap gap-2">
            {message.citations.map((citation) => (
              <button
                key={citation.index}
                onClick={() => onCitationSelect(citation)}
                className="inline-flex items-center gap-1.5 rounded-full border bg-[#f8f8f5] px-2.5 py-1 text-[11px] text-[#526355] hover:bg-[#eef1ec]"
              >
                <span className="font-semibold">[{citation.index}]</span>
                <span className="max-w-[170px] truncate">{citation.filename}</span>
                <span>· {citationTime(citation)}</span>
              </button>
            ))}
          </div>
        )}
      </div>
    </article>
  );
}
