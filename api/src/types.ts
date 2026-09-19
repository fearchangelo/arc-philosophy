export type Role = "member" | "leader";
export type SenderRole = Role | "admin";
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
  /** Used for nearest-chapter suggestion (see docs/PLAN.md's Stack section). */
  lat: number;
  lng: number;
  mode: ChapterMode;
  createdAt: string;
}

/** Directory listing shape - a denormalized subset of Chapter, see chapters/repo.ts. */
export type ChapterSummary = Pick<
  Chapter,
  "id" | "name" | "city" | "country" | "lat" | "lng"
> & { distanceKm?: number };

export interface Membership {
  chapterId: string;
  userId: string;
  role: Role;
  mutedByLeader: boolean;
  selfMuted: boolean;
  joinedAt: string;
}

export interface ChatMessage {
  chapterId: string;
  id: string;
  senderId: string;
  /** Denormalized at write time so read-side self-mute filtering (SPEC.md
   *  "Chat") needs no per-message membership lookup. */
  senderRole: SenderRole;
  text: string;
  sentAt: string;
}

export interface AuditLogEntry {
  id: string;
  actorId: string;
  action: string;
  target: string;
  at: string;
}
