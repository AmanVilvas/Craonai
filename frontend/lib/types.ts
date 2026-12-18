export type MediaFile = {
  id: string;
  filename: string;
  kind: "image" | "video" | "audio";
  status: "processing" | "ready" | "error";
  error?: string;
  originalAvailable?: boolean;
};

export type Citation = {
  index: number;
  mediaId: string;
  filename: string;
  kind: string;
  start: number | null;
  end: number | null;
  text: string;
};

export type ChatMessage = {
  role: "user" | "assistant";
  content: string;
  citations?: Citation[];
};

export type Conversation = {
  id: string;
  title: string;
  mediaIds: string[];
  messages?: ChatMessage[];
  createdAt?: string;
  updatedAt?: string;
};
