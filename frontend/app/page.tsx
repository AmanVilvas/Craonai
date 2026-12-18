"use client";

import { useEffect, useState } from "react";
import { ChatPanel } from "@/components/chat-panel";
import { EvidencePanel } from "@/components/evidence-panel";
import { MediaSidebar } from "@/components/media-sidebar";
import { useAssistant } from "@/hooks/use-assistant";
import type { ChatMessage, Citation } from "@/lib/types";

// first citation of the newest answer that has any, so the evidence panel isnt empty
function latestCitation(messages: ChatMessage[]) {
  const answer = [...messages].reverse().find((message) => message.role === "assistant" && message.citations?.length);
  return answer?.citations?.[0] ?? null;
}

export default function Home() {
  const assistant = useAssistant();
  const [selectedCitation, setSelectedCitation] = useState<Citation | null>(null);

  useEffect(() => {
    setSelectedCitation(latestCitation(assistant.messages));
  }, [assistant.messages, assistant.conversationId]);

  const contextFiles = assistant.files.filter((file) => assistant.conversationMediaIds.includes(file.id));

  return (
    <main className="flex h-[100svh] min-h-[600px] flex-col overflow-hidden bg-white text-[#252a26] md:flex-row">
      <div className="shrink-0">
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
          onNewChat={() => void assistant.createChat()}
          onStartNewChatWithUploads={() => void assistant.createChat(assistant.pendingUploadIds)}
          onOpenConversation={(id) => void assistant.openConversation(id)}
          onToggleMedia={assistant.toggleContextMedia}
          onSelectAll={assistant.selectAllContextMedia}
          onClearSelection={assistant.clearContextMedia}
          onAddUploadsToChat={() => void assistant.addPendingToCurrentChat()}
          onDismissUploads={assistant.dismissPendingUploads}
        />
      </div>
      <ChatPanel
        contextFiles={contextFiles}
        conversationTitle={assistant.conversationTitle}
        messages={assistant.messages}
        busy={assistant.busy}
        notice={assistant.notice}
        onAsk={assistant.ask}
        onRemoveContext={(id) => assistant.toggleContextMedia(id, false)}
        onCitationSelect={setSelectedCitation}
      />
      <div className="hidden shrink-0 xl:block">
        <EvidencePanel citation={selectedCitation} files={assistant.files} workspace={assistant.workspace} />
      </div>
    </main>
  );
}
