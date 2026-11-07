import { useEffect } from "react";

const NO_ZOOM_CONTENT =
  "width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no";

// Disables pinch/double-tap zoom and input-focus auto-zoom for as long as
// the calling page is mounted, restoring the app's normal (zoomable)
// viewport on unmount - used only by the pre-auth screens (Login,
// PhoneLogin, Callback), which are meant to feel like a single fixed
// native-app screen, not a scrollable/zoomable web page. Scoped per-page
// rather than set once in index.html so the rest of the app keeps normal
// pinch-zoom.
export function useLockViewport(): void {
  useEffect(() => {
    const meta = document.querySelector('meta[name="viewport"]');
    if (!meta) return;
    const original = meta.getAttribute("content");
    // The apps' viewport-fit=cover (index.html) has to survive the lock:
    // without it these screens lose the system bar sizes.
    const cover = original?.includes("viewport-fit=cover") ? ", viewport-fit=cover" : "";
    meta.setAttribute("content", NO_ZOOM_CONTENT + cover);
    return () => {
      if (original !== null) meta.setAttribute("content", original);
    };
  }, []);
}
