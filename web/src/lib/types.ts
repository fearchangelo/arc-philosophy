// Mirrors api/src/types.ts - kept as a separate copy for now rather than a
// shared workspace package (see docs/PLAN.md's Repo Structure: revisit once
// this duplication actually starts hurting, likely Phase 2).

export type ChapterMode = "open" | "announcement-only";

export interface Chapter {
  id: string;
  name: string;
  city: string;
  country: string;
  language: string;
  timezone: string;
  logoUrl: string | null;
  groupPhotoUrl: string | null;
  lat: number;
  lng: number;
  mode: ChapterMode;
  createdAt: string;
}

export interface ChapterSummary {
  id: string;
  name: string;
  city: string;
  country: string;
  lat: number;
  lng: number;
  distanceKm?: number;
}

export interface Membership {
  chapterId: string;
  userId: string;
  role: "member" | "leader";
  mutedByLeader: boolean;
  selfMuted: boolean;
  joinedAt: string;
}

export interface ChatMessage {
  chapterId: string;
  id: string;
  senderId: string;
  senderRole: "member" | "leader" | "admin";
  text: string;
  sentAt: string;
}

export interface MessagePage {
  messages: ChatMessage[];
  nextCursor: string | undefined;
}

export interface AuditLogEntry {
  id: string;
  actorId: string;
  action: string;
  target: string;
  at: string;
}

export interface AuditPage {
  entries: AuditLogEntry[];
  nextCursor: string | undefined;
}
