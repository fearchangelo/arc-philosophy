import { useSyncExternalStore } from "react";

// Whether the signed-in account is suspended (a Facilitator/Admin removed
// them for breaking the Terms - api/src/http/handler.ts's
// SUSPENDED_ALLOWED). The API is what enforces it: every route but their
// own profile and data answers 403 with code "suspended". This is only
// what the app shows in response - App.tsx swaps every screen but Profile
// and the legal pages for Suspended.tsx.
//
// Learned from the API itself (lib/api.ts): GET /me/profile says so at
// startup, and any refused request flips it mid-session. Kept in memory
// only, so a lifted suspension is picked up on the next open.

let suspended = false;
const listeners = new Set<() => void>();

export function isSuspended(): boolean {
  return suspended;
}

export function setSuspended(value: boolean): void {
  if (suspended === value) return;
  suspended = value;
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useSuspended(): boolean {
  return useSyncExternalStore(subscribe, isSuspended);
}
