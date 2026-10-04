import { logoutUrl } from "./auth";
import { unregisterPush } from "./native";

// Shared by TopNav.tsx's account menu and Profile.tsx's Sign out button.
export async function signOut(): Promise<void> {
  // In the app: this phone stops getting this user's pushes (needs the
  // session, so before logoutUrl clears it).
  await unregisterPush();
  window.location.href = logoutUrl();
}
