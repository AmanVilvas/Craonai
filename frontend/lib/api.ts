// Tiny wrapper around fetch for every backend endpoint the ui uses.
import type { Citation, Conversation, MediaFile } from "@/lib/types";

export const API = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000";

type AskResult = { answer: string; citations: Citation[] };

function withQuery(path: string, params: Record<string, string>) {
  return `${API}${path}?${new URLSearchParams(params)}`;
}

function jsonBody(method: "POST" | "PATCH", body: unknown): RequestInit {
  return { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) };
}

// FastAPI puts error messages in `detail`, so we throw that for the ui to show
async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, init);
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(body.detail || "Something went wrong");
  return body as T;
}

export function mediaContentUrl(workspace: string, mediaId: string) {
  return withQuery(`/api/files/${encodeURIComponent(mediaId)}/content`, { workspace });
}

export function listFiles(workspace: string) {
  return request<{ files: MediaFile[] }>(withQuery("/api/files", { workspace }));
}

export function uploadMedia(workspace: string, selected: FileList) {
  const body = new FormData();
  body.append("workspace", workspace);
  body.append("ai_consent", "true");
  Array.from(selected).forEach((file) => body.append("files", file));
  return request<{ files: MediaFile[] }>(`${API}/api/files`, { method: "POST", body });
}

export function listConversations(workspace: string) {
  return request<{ conversations: Conversation[] }>(withQuery("/api/conversations", { workspace }));
}

export function getConversation(workspace: string, conversationId: string) {
  return request<Conversation>(withQuery(`/api/conversations/${encodeURIComponent(conversationId)}`, { workspace }));
}

export function createConversation(workspace: string, mediaIds: string[] = []) {
  return request<Conversation>(`${API}/api/conversations`, jsonBody("POST", { workspace, mediaIds }));
}

export function updateConversation(workspace: string, conversationId: string, mediaIds: string[]) {
  return request<Conversation>(
    `${API}/api/conversations/${encodeURIComponent(conversationId)}`,
    jsonBody("PATCH", { workspace, mediaIds }),
  );
}

export function askQuestion(workspace: string, conversationId: string, question: string, mediaIds?: string[]) {
  // leaving mediaIds out means "use every file in this chat"
  const payload = mediaIds === undefined ? { workspace, conversationId, question } : { workspace, conversationId, question, mediaIds };
  return request<AskResult>(`${API}/api/ask`, jsonBody("POST", payload));
}
