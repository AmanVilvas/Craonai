"use client";

import { Fragment, useEffect, useRef, useState, type FormEvent } from "react";
import { ArrowUp, ArrowUpRight, AudioLines, Image as ImageIcon, LoaderCircle, Menu, Sparkles, Video, X } from "lucide-react";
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
  return formatTimestamp(citation.start) ?? (citation.kind === "image_description" ? "Image" : "No time");
}

type Props = {
  contextFiles: MediaFile[];
  conversationTitle: string;
  messages: ChatMessage[];
  selectedCitation: Citation | null;
  busy: boolean;
  notice: string;
  onAsk: (question: string) => void;
  onRemoveContext: (id: string) => void;
  onCitationSelect: (citation: Citation) => void;
  onOpenLibrary: () => void;
};

export function ChatPanel({
  contextFiles, conversationTitle, messages, selectedCitation, busy, notice,
  onAsk, onRemoveContext, onCitationSelect, onOpenLibrary,
}: Props) {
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
    <section className="flex min-h-0 min-w-0 flex-1 flex-col bg-background">
      <header className="flex shrink-0 items-center gap-3 border-b px-4 py-3 md:px-7">
        <Button variant="ghost" size="icon" className="-ml-1 size-9 shrink-0 md:hidden" onClick={onOpenLibrary} aria-label="Open library and chats">
          <Menu className="size-5" />
        </Button>
        <div className="min-w-0 flex-1">
          <h1 className="truncate text-sm font-semibold">{conversationTitle}</h1>
          <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
            {contextFiles.length ? (
              contextFiles.map((file) => (
                <span key={file.id} className="inline-flex max-w-[190px] items-center gap-0.5 rounded-full border bg-surface py-0.5 pl-2.5 pr-1 text-[11px] text-sage-700">
                  <span className="truncate">{file.filename}</span>
                  <button
                    aria-label={`Remove ${file.filename} from this chat`}
                    onClick={() => onRemoveContext(file.id)}
                    disabled={busy}
                    className="rounded-full p-0.5 text-sage-600 transition-colors hover:bg-sage-100 disabled:opacity-50"
                  >
                    <X className="size-3" />
                  </button>
                </span>
              ))
            ) : (
              <p className="text-xs text-muted-foreground">No files in this chat yet. Tick some in the library.</p>
            )}
          </div>
        </div>
        <span className="tabular hidden shrink-0 rounded-full border bg-surface px-3 py-1 text-xs text-muted-foreground sm:block">
          {plural(readyCount, "source")}
        </span>
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-8 md:px-8 lg:px-12">
        <div className="mx-auto flex min-h-full max-w-[720px] flex-col">
          {messages.length === 0 ? (
            <div className="my-auto py-10">
              <span className="mb-5 flex size-11 items-center justify-center rounded-2xl bg-sage-100 text-sage-700"><Sparkles className="size-5" /></span>
              <h2 className="max-w-lg text-balance text-[32px] font-semibold leading-[1.1] tracking-[-0.035em] sm:text-4xl">
                Bring your files together. Find the details that matter.
              </h2>
              <p className="mt-3 max-w-md text-[15px] leading-relaxed text-muted-foreground">
                Ask across photos, recordings and video. Every answer comes with a source you can check.
              </p>
              <ul className="mt-8 divide-y overflow-hidden rounded-xl border">
                {SUGGESTIONS.map(({ icon: Icon, text }) => (
                  <li key={text}>
                    <button
                      disabled={!canAsk}
                      onClick={() => onAsk(text)}
                      className="group flex w-full items-center gap-3 bg-background px-4 py-3 text-left text-sm transition-colors hover:bg-sage-50 disabled:cursor-not-allowed disabled:opacity-55 disabled:hover:bg-background"
                    >
                      <Icon className="size-4 shrink-0 text-sage-600" />
                      <span className="flex-1">{text}</span>
                      <ArrowUpRight className="size-4 shrink-0 text-sage-400 opacity-0 transition-opacity group-enabled:group-hover:opacity-100" />
                    </button>
                  </li>
                ))}
              </ul>
              {!readyCount && <p className="mt-3 text-xs text-muted-foreground">Add a ready file to this chat to try these.</p>}
            </div>
          ) : (
            <div className="space-y-7">
              {messages.map((message, index) => (
                <MessageRow
                  key={`${index}-${message.role}`}
                  message={message}
                  selectedCitation={selectedCitation}
                  onCitationSelect={onCitationSelect}
                />
              ))}
              {busy && (
                <div className="flex items-center gap-2.5 text-[13px] text-muted-foreground" role="status">
                  <LoaderCircle className="size-4 animate-spin text-sage-600" />Searching your media and checking the evidence…
                </div>
              )}
              <div ref={bottom} />
            </div>
          )}
        </div>
      </div>

      <div className="shrink-0 px-4 pb-4 pt-2 md:px-8 lg:px-12">
        {notice && <p role="alert" className="mx-auto mb-2 max-w-[720px] rounded-lg bg-destructive/10 px-3 py-2 text-[13px] text-destructive">{notice}</p>}
        <form
          onSubmit={submit}
          className="mx-auto flex max-w-[720px] items-end gap-2 rounded-2xl border bg-background p-2 shadow-[0_6px_24px_-12px_rgb(40_60_49/0.25)] transition-[border-color,box-shadow] focus-within:border-ring focus-within:ring-3 focus-within:ring-ring/20"
        >
          <Textarea
            value={question}
            onChange={(event) => setQuestion(event.target.value)}
            placeholder={readyCount ? "Ask anything about the selected files…" : "Add a ready file to this chat to start…"}
            aria-label="Your question"
            rows={1}
            className="max-h-36 min-h-11 resize-none border-0 bg-transparent px-3 py-3 shadow-none focus-visible:ring-0"
            disabled={!canAsk}
            onKeyDown={(event) => {
              // enter sends, shift+enter makes a new line
              if (event.key === "Enter" && !event.shiftKey) {
                event.preventDefault();
                submit(event);
              }
            }}
          />
          <Button type="submit" size="icon" className="mb-0.5 size-9 shrink-0 rounded-xl" disabled={!question.trim() || !canAsk} aria-label="Send question">
            {busy ? <LoaderCircle className="size-4 animate-spin" /> : <ArrowUp className="size-4" />}
          </Button>
        </form>
        <p className="mt-2 text-center text-[11px] text-muted-foreground">Answers come from your files only. Check the cited evidence for context.</p>
      </div>
    </section>
  );
}

// turns "[1]" inside an answer into a button that opens that citation
function AnswerText({ content, citations, onSelect }: { content: string; citations: Citation[]; onSelect: (citation: Citation) => void }) {
  return (
    <p className="whitespace-pre-wrap text-[15px] leading-7 text-foreground/90">
      {content.split(/(\[\d+\])/g).map((part, index) => {
        const citation = /^\[(\d+)\]$/.test(part) ? citations.find((item) => item.index === Number(part.slice(1, -1))) : undefined;
        if (!citation) return <Fragment key={index}>{part}</Fragment>;
        return (
          <button
            key={index}
            onClick={() => onSelect(citation)}
            aria-label={`Open source ${citation.index}: ${citation.filename}`}
            className="tabular mx-0.5 inline-flex h-[18px] min-w-[18px] -translate-y-px items-center justify-center rounded-md bg-sage-100 px-1 align-baseline text-[11px] font-semibold text-sage-700 transition-colors hover:bg-primary hover:text-primary-foreground"
          >
            {citation.index}
          </button>
        );
      })}
    </p>
  );
}

type RowProps = { message: ChatMessage; selectedCitation: Citation | null; onCitationSelect: (citation: Citation) => void };

function MessageRow({ message, selectedCitation, onCitationSelect }: RowProps) {
  const citations = message.citations ?? [];

  if (message.role === "user") {
    return (
      <article className="flex justify-end animate-in fade-in slide-in-from-bottom-1 duration-300">
        <p className="max-w-[85%] whitespace-pre-wrap rounded-2xl rounded-br-md bg-secondary px-4 py-2.5 text-[15px] leading-relaxed">{message.content}</p>
      </article>
    );
  }

  return (
    <article className="flex gap-3 animate-in fade-in slide-in-from-bottom-1 duration-300">
      <span className="mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-full bg-sage-100 text-sage-700"><Sparkles className="size-3.5" /></span>
      <div className="min-w-0 flex-1">
        <AnswerText content={message.content} citations={citations} onSelect={onCitationSelect} />
        {!!citations.length && (
          <div className="mt-3 flex flex-wrap gap-1.5">
            {citations.map((citation) => {
              const active = selectedCitation === citation;
              return (
                <button
                  key={citation.index}
                  onClick={() => onCitationSelect(citation)}
                  aria-pressed={active}
                  className={`inline-flex max-w-full items-center gap-2 rounded-lg border py-1 pl-1 pr-2.5 text-xs transition-colors ${
                    active ? "border-sage-400 bg-sage-100" : "bg-surface hover:border-sage-300 hover:bg-sage-50"
                  }`}
                >
                  <span className="tabular flex size-5 shrink-0 items-center justify-center rounded-md bg-sage-100 text-[11px] font-semibold text-sage-700">{citation.index}</span>
                  <span className="max-w-[160px] truncate">{citation.filename}</span>
                  <span className="tabular shrink-0 font-mono text-[11px] text-muted-foreground">{citationTime(citation)}</span>
                </button>
              );
            })}
          </div>
        )}
      </div>
    </article>
  );
}
