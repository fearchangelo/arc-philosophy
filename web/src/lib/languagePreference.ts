import { api } from "./api";
import { getIdToken } from "./auth";
import {
  getLanguage,
  isLanguage,
  pendingLanguage,
  setLanguage,
  setPendingLanguage,
  type Language,
} from "../i18n";

// The app language lives on the user's profile (GET/PUT /me/profile's
// "language"), so it follows them to every device. Signed out there's no
// profile yet: a pick is held for this tab only (i18n's pendingLanguage)
// and moved onto the profile as soon as they sign in.

const PROFILE_TIMEOUT_MS = 3000;

// The signed-in user's saved language, for the first render (main.tsx).
// null when signed out, not set yet, or the profile is slow/unreachable -
// the app then starts in the link/browser language rather than waiting.
export async function savedLanguage(): Promise<Language | null> {
  if (!getIdToken()) return null;
  try {
    const profile = await Promise.race([
      api.getMyProfile(),
      new Promise<null>((resolve) => setTimeout(() => resolve(null), PROFILE_TIMEOUT_MS)),
    ]);
    return profile && isLanguage(profile.language) ? profile.language : null;
  } catch {
    return null;
  }
}

// LanguagePicker.tsx's Confirm: saved to the profile when signed in,
// held for this tab (and saved at sign-in) when not.
export async function chooseLanguage(lang: Language): Promise<void> {
  if (getIdToken()) {
    try {
      await api.updateMyProfile({ language: lang });
    } catch {
      // Not saved - it still applies now, and the next pick retries.
    }
  } else {
    setPendingLanguage(lang);
  }
  await setLanguage(lang);
}

// Right after sign-in (App.tsx): a language picked on the sign-in screen
// is the newest choice, so it goes onto the profile; otherwise the
// profile's own saved language takes over from the browser default.
export async function syncLanguageWithProfile(): Promise<void> {
  const pending = pendingLanguage();
  try {
    if (pending) {
      await api.updateMyProfile({ language: pending });
      setPendingLanguage(null);
      return;
    }
    const saved = await savedLanguage();
    if (saved && saved !== getLanguage()) await setLanguage(saved);
  } catch {
    // Profile unreachable - keep the current language, try again next time.
  }
}
