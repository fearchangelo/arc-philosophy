import { config } from "./config";
import { getIdToken } from "./auth";
import type { AuditPage, Chapter, ChapterSummary, ChatMessage, MessagePage } from "./types";

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const token = getIdToken();
  const response = await fetch(`${config.apiUrl}${path}`, {
    ...init,
    headers: {
      "content-type": "application/json",
      ...(token ? { authorization: token } : {}),
      ...init?.headers,
    },
  });
  if (!response.ok) {
    const body = await response.json().catch(() => ({ error: response.statusText }));
    throw new Error((body as { error?: string }).error ?? `Request failed: ${response.status}`);
  }
  if (response.status === 204) return undefined as T;
  return (await response.json()) as T;
}

export const api = {
  listChapters: (near?: { lat: number; lng: number }) => {
    const q = near ? `?lat=${near.lat}&lng=${near.lng}` : "";
    return request<ChapterSummary[]>(`/chapters${q}`);
  },
  getChapter: (chapterId: string) => request<Chapter>(`/chapters/${chapterId}`),
  joinChapter: (chapterId: string) =>
    request(`/chapters/${chapterId}/membership`, { method: "POST" }),
  leaveChapter: (chapterId: string) =>
    request(`/chapters/${chapterId}/membership`, { method: "DELETE" }),
  listMessages: (chapterId: string, since?: string) => {
    const q = since ? `?since=${since}` : "";
    return request<MessagePage>(`/chapters/${chapterId}/messages${q}`);
  },
  postMessage: (chapterId: string, text: string) =>
    request<ChatMessage>(`/chapters/${chapterId}/messages`, {
      method: "POST",
      body: JSON.stringify({ text }),
    }),
  setSelfMute: (chapterId: string, selfMuted: boolean) =>
    request(`/chapters/${chapterId}/self-mute`, {
      method: "PUT",
      body: JSON.stringify({ selfMuted }),
    }),
  listAuditLog: () => request<AuditPage>("/admin/audit-log"),
};
