import { getLanguage } from "../i18n";
import { nativeShare } from "./native";

// A group/meeting path as the sharer's language sees it: /pt/chapters/...
// for anything but English. CloudFront serves that path's own link
// preview, in that language (api/src/chapters/og-snapshot.ts), and the
// app sends whoever opens it on to the plain path (App.tsx's
// LocalizedLink), in that language unless they've picked their own.
export function localizedPath(path: string): string {
  const lang = getLanguage();
  return lang === "en" ? path : `/${lang}${path}`;
}

// Shared by ChapterChat.tsx and MeetingDetail.tsx's Share buttons - same
// share-sheet-or-clipboard fallback TopicDetailModal.tsx already uses for
// topic text, just sharing a page's own URL instead of a text summary, so
// whoever opens it lands on that group/meeting directly (see this app's
// "browse and share while signed out" support).
export async function shareLink(
  title: string,
  url: string,
): Promise<"shared" | "copied" | "failed"> {
  // The app's native share sheet first (Android's web view has no Web Share).
  const native = await nativeShare(title, url);
  if (native) return native;
  if (navigator.share) {
    try {
      await navigator.share({ title, url });
      return "shared";
    } catch {
      // AbortError from the user dismissing the share sheet - not a real
      // failure, nothing to show for it.
      return "failed";
    }
  }
  try {
    await navigator.clipboard.writeText(url);
    return "copied";
  } catch {
    return "failed";
  }
}
