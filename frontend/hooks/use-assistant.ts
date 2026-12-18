"use client";

// All the app state lives in this one hook: workspace, files, chats, messages.
// Components stay dumb and just call the functions it returns.

import { useCallback, useEffect, useState } from "react";
import {
  askQuestion,
  createConversation,
  getConversation,
  listConversations,
  listFiles,
  updateConversation,
  uploadMedia,
} from "@/lib/api";
import { errorMessage } from "@/lib/format";
import type { ChatMessage, Conversation, MediaFile } from "@/lib/types";

const WORKSPACE_KEY = "media-workspace";
const CONVERSATION_KEY = "media-conversation";
const DEFAULT_TITLE = "New chat";
const TITLE_LENGTH = 72;
const POLL_MS = 3000;

// the workspace id is just a random uuid kept in localStorage, there is no login
function getOrCreateWorkspaceId() {
  let id = localStorage.getItem(WORKSPACE_KEY);
  if (!id) {
    id = crypto.randomUUID();
    localStorage.setItem(WORKSPACE_KEY, id);
  }
  return id;
}

// put a chat at the top of the sidebar list (replacing the old copy if any)
function moveToTop(list: Conversation[], conversation: Conversation) {
  return [conversation, ...list.filter((item) => item.id !== conversation.id)];
}

export function useAssistant() {
  const [workspace, setWorkspace] = useState("");
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [conversationId, setConversationId] = useState("");
  const [conversationTitle, setConversationTitle] = useState(DEFAULT_TITLE);
  const [conversationMediaIds, setConversationMediaIds] = useState<string[]>([]);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [files, setFiles] = useState<MediaFile[]>([]);
  // ids of files uploaded just now that the user hasnt put into a chat yet
  const [pendingUploadIds, setPendingUploadIds] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [aiConsent, setAiConsent] = useState(false);

  const showConversation = useCallback((conversation: Conversation) => {
    setConversationId(conversation.id);
    setConversationTitle(conversation.title || DEFAULT_TITLE);
    setConversationMediaIds(conversation.mediaIds || []);
    setMessages(conversation.messages || []);
    localStorage.setItem(CONVERSATION_KEY, conversation.id);
    setConversations((current) => moveToTop(current, conversation));
  }, []);

  // first load: find the workspace, open the last chat, then keep polling files
  useEffect(() => {
    let cancelled = false;
    let timer = 0;

    async function start() {
      const workspaceId = getOrCreateWorkspaceId();
      setWorkspace(workspaceId);

      try {
        const [mediaResult, chatResult] = await Promise.all([listFiles(workspaceId), listConversations(workspaceId)]);
        const savedId = localStorage.getItem(CONVERSATION_KEY);
        const saved = chatResult.conversations.find((item) => item.id === savedId);
        const activeId = saved?.id ?? chatResult.conversations[0]?.id;
        const conversation = activeId
          ? await getConversation(workspaceId, activeId)
          : await createConversation(workspaceId);
        if (cancelled) return;

        setFiles(mediaResult.files);
        setConversations(chatResult.conversations);
        showConversation(conversation);
        setNotice("");
      } catch (error) {
        if (!cancelled) setNotice(errorMessage(error, "Could not load your workspace."));
      }

      // processing happens in the background on the server, so we poll for status changes
      timer = window.setInterval(() => {
        listFiles(workspaceId)
          .then((result) => { if (!cancelled) setFiles(result.files); })
          .catch((error: unknown) => { if (!cancelled) setNotice(errorMessage(error, "Could not refresh your media library.")); });
      }, POLL_MS);
    }

    void start();
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [showConversation]);

  // shared "busy + clear notice + catch error" wrapper for user actions
  const runAction = useCallback(async (action: () => Promise<void>, failMessage: string) => {
    setBusy(true);
    setNotice("");
    try {
      await action();
    } catch (error) {
      setNotice(errorMessage(error, failMessage));
    } finally {
      setBusy(false);
    }
  }, []);

  const openConversation = useCallback(async (id: string) => {
    if (!workspace || id === conversationId) return;
    await runAction(async () => showConversation(await getConversation(workspace, id)), "Could not open that conversation.");
  }, [conversationId, runAction, showConversation, workspace]);

  const createChat = useCallback(async (mediaIds: string[] = []) => {
    if (!workspace) return;
    await runAction(async () => {
      showConversation(await createConversation(workspace, mediaIds));
      setPendingUploadIds([]);
    }, "Could not start a new chat.");
  }, [runAction, showConversation, workspace]);

  // optimistic: update the ui right away, roll back if the server says no
  const saveConversationMedia = useCallback(async (mediaIds: string[]) => {
    if (!workspace || !conversationId) return false;
    const nextIds = [...new Set(mediaIds)];
    const previousIds = conversationMediaIds;
    setConversationMediaIds(nextIds);
    try {
      const conversation = await updateConversation(workspace, conversationId, nextIds);
      setConversationTitle(conversation.title || DEFAULT_TITLE);
      setConversations((current) => moveToTop(current, conversation));
      return true;
    } catch (error) {
      setConversationMediaIds(previousIds);
      setNotice(errorMessage(error, "Could not save this chat's media context."));
      return false;
    }
  }, [conversationId, conversationMediaIds, workspace]);

  const toggleContextMedia = useCallback((mediaId: string, selected: boolean) => {
    const nextIds = selected
      ? [...conversationMediaIds, mediaId]
      : conversationMediaIds.filter((id) => id !== mediaId);
    void saveConversationMedia(nextIds);
  }, [conversationMediaIds, saveConversationMedia]);

  const selectAllContextMedia = useCallback(() => {
    const readyIds = files.filter((file) => file.status === "ready").map((file) => file.id);
    void saveConversationMedia(readyIds);
  }, [files, saveConversationMedia]);

  const clearContextMedia = useCallback(() => {
    void saveConversationMedia([]);
  }, [saveConversationMedia]);

  const addPendingToCurrentChat = useCallback(async () => {
    const saved = await saveConversationMedia([...conversationMediaIds, ...pendingUploadIds]);
    if (saved) setPendingUploadIds([]);
  }, [conversationMediaIds, pendingUploadIds, saveConversationMedia]);

  const upload = useCallback(async (selected: FileList | null) => {
    if (!selected?.length || !workspace) return;
    if (!aiConsent) {
      setNotice("Confirm that selected media may be sent to Vercel AI Gateway for analysis.");
      return;
    }
    await runAction(async () => {
      const result = await uploadMedia(workspace, selected);
      const newIds = result.files.map((file) => file.id);
      setPendingUploadIds((current) => [...new Set([...current, ...newIds])]);
      setFiles((await listFiles(workspace)).files);
    }, "Upload failed.");
  }, [aiConsent, runAction, workspace]);

  const ask = useCallback(async (question: string) => {
    const prompt = question.trim();
    if (!prompt || !workspace || !conversationId || busy || !conversationMediaIds.length) return;

    // show the question immediately, remove it again if the request fails
    const userMessage: ChatMessage = { role: "user", content: prompt };
    setMessages((previous) => [...previous, userMessage]);

    await runAction(async () => {
      try {
        const result = await askQuestion(workspace, conversationId, prompt, conversationMediaIds);
        setMessages((previous) => [...previous, { role: "assistant", content: result.answer, citations: result.citations || [] }]);
      } catch (error) {
        setMessages((previous) => previous.filter((message) => message !== userMessage));
        throw error;
      }
      // the server names the chat after its first question, mirror that here
      if (conversationTitle === DEFAULT_TITLE) {
        const title = prompt.slice(0, TITLE_LENGTH);
        setConversationTitle(title);
        setConversations((current) => current.map((item) => (item.id === conversationId ? { ...item, title } : item)));
      }
    }, "Question failed.");
  }, [busy, conversationId, conversationMediaIds, conversationTitle, runAction, workspace]);

  const dismissPendingUploads = useCallback(() => setPendingUploadIds([]), []);

  return {
    workspace,
    conversationId,
    conversationTitle,
    conversations,
    conversationMediaIds,
    pendingUploadIds,
    files,
    messages,
    busy,
    notice,
    aiConsent,
    setAiConsent,
    upload,
    ask,
    openConversation,
    createChat,
    toggleContextMedia,
    selectAllContextMedia,
    clearContextMedia,
    addPendingToCurrentChat,
    dismissPendingUploads,
  };
}
