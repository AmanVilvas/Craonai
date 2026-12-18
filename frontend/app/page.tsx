"use client";

import { useEffect, useState } from "react";
import { ChatPanel } from "@/components/chat-panel";
import { EvidencePanel } from "@/components/evidence-panel";
import { MediaSidebar } from "@/components/media-sidebar";
import { Drawer } from "@/components/ui/drawer";
import { useAssistant } from "@/hooks/use-assistant";
import type { ChatMessage, Citation } from "@/lib/types";

// first citation of the newest answer that has any, so the evidence panel isnt empty
function latestCitation(messages: ChatMessage[]) {
  const answer = [...messages].reverse().find((message) => message.role === "assistant" && message.citations?.length);
  return answer?.citations?.[0] ?? null;
}

// the evidence panel sits beside the chat on wide screens, below that it slides over
const WIDE_SCREEN = "(min-width: 1280px)";

export default function Home() {
  const assistant = useAssistant();
  const [selectedCitation, setSelectedCitation] = useState<Citation | null>(null);
  const [libraryOpen, setLibraryOpen] = useState(false);
  const [evidenceOpen, setEvidenceOpen] = useState(false);

  useEffect(() => {
    setSelectedCitation(latestCitation(assistant.messages));
  }, [assistant.messages, assistant.conversationId]);

  const contextFiles = assistant.files.filter((file) => assistant.conversationMediaIds.includes(file.id));

  function selectCitation(citation: Citation) {
    setSelectedCitation(citation);
    if (!window.matchMedia(WIDE_SCREEN).matches) setEvidenceOpen(true);
  }

  // same sidebar in two places: fixed on desktop, inside a drawer on phones
  function sidebar(closeAfterNavigation: boolean) {
    const done = () => closeAfterNavigation && setLibraryOpen(false);
    return (
      <MediaSidebar
        files={assistant.files}
        conversations={assistant.conversations}
        conversationId={assistant.conversationId}
        conversationMediaIds={assistant.conversationMediaIds}
        pendingUploadIds={assistant.pendingUploadIds}
        busy={assistant.busy}
        aiConsent={assistant.aiConsent}
        onConsentChange={assistant.setAiConsent}
        onUpload={assistant.upload}
        onNewChat={() => { void assistant.createChat(); done(); }}
        onStartNewChatWithUploads={() => { void assistant.createChat(assistant.pendingUploadIds); done(); }}
        onOpenConversation={(id) => { void assistant.openConversation(id); done(); }}
        onToggleMedia={assistant.toggleContextMedia}
        onSelectAll={assistant.selectAllContextMedia}
        onClearSelection={assistant.clearContextMedia}
        onAddUploadsToChat={() => void assistant.addPendingToCurrentChat()}
        onDismissUploads={assistant.dismissPendingUploads}
      />
    );
  }

  const evidence = <EvidencePanel citation={selectedCitation} files={assistant.files} workspace={assistant.workspace} />;

  return (
    <main className="flex h-[100svh] overflow-hidden bg-background text-foreground">
      <aside className="hidden w-[280px] shrink-0 border-r md:block">{sidebar(false)}</aside>

      <ChatPanel
        contextFiles={contextFiles}
        conversationTitle={assistant.conversationTitle}
        messages={assistant.messages}
        selectedCitation={selectedCitation}
        busy={assistant.busy}
        notice={assistant.notice}
        onAsk={assistant.ask}
        onRemoveContext={(id) => assistant.toggleContextMedia(id, false)}
        onCitationSelect={selectCitation}
        onOpenLibrary={() => setLibraryOpen(true)}
      />

      <aside className="hidden w-[340px] shrink-0 border-l xl:block">{evidence}</aside>

      <Drawer open={libraryOpen} onOpenChange={setLibraryOpen} side="left" title="Library and chats">
        {sidebar(true)}
      </Drawer>
      <Drawer open={evidenceOpen} onOpenChange={setEvidenceOpen} side="right" title="Evidence" className="w-[min(92vw,380px)]">
        {evidence}
      </Drawer>
    </main>
  );
}
