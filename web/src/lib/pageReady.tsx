import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { t } from "../i18n";
import { inflightCount, onInflightChange } from "./inflight";

// Holds a page back until every piece of data it (and the panels inside
// it) loads on arrival is in, then shows it all at once - instead of the
// page painting section by section as each request lands, with the layout
// jumping around under the user.
//
// The gate renders the page hidden (so its loads still run) behind one
// spinner until no API request is in flight (lib/inflight.ts - this
// catches every panel's fetches, and requests chained off earlier ones),
// nothing declared with usePageLoading() is pending (for waits that aren't
// API requests, like asking for the device's location), and the page's
// images have arrived. Only the first reveal is gated: later refreshes
// (chat polling, filters, "show more") update in place.

const MAX_WAIT_MS = 10_000; // reveal anyway, rather than strand the user on a slow request
const SETTLE_MS = 80; // lets requests chained off a just-finished one start before calling it idle
const MAX_IMAGE_WAIT_MS = 3_000;

// Resolves once every eagerly-loaded image under `root` has loaded or
// failed (lazy ones never load while hidden, so they're skipped).
function imagesLoaded(root: HTMLElement): Promise<void> {
  const pendingImages = Array.from(root.querySelectorAll("img")).filter(
    (img) => !img.complete && img.loading !== "lazy",
  );
  if (pendingImages.length === 0) return Promise.resolve();
  const loads = pendingImages.map(
    (img) =>
      new Promise<void>((resolve) => {
        img.addEventListener("load", () => resolve(), { once: true });
        img.addEventListener("error", () => resolve(), { once: true });
      }),
  );
  return Promise.race([
    Promise.all(loads).then(() => undefined),
    new Promise<void>((resolve) => setTimeout(resolve, MAX_IMAGE_WAIT_MS)),
  ]);
}

interface Registry {
  add(): () => void;
}

const PageReadyContext = createContext<Registry | null>(null);

export function PageReadyGate({ children }: { children: ReactNode }) {
  const pending = useRef(0);
  const [pendingCount, setPendingCount] = useState(0);
  const [revealed, setRevealed] = useState(false);
  const [inflight, setInflight] = useState(inflightCount());
  const pageRef = useRef<HTMLDivElement>(null);

  useEffect(() => onInflightChange(() => setInflight(inflightCount())), []);

  const add = useCallback(() => {
    pending.current += 1;
    setPendingCount(pending.current);
    let done = false;
    return () => {
      if (done) return;
      done = true;
      pending.current -= 1;
      setPendingCount(pending.current);
    };
  }, []);
  const registry = useMemo(() => ({ add }), [add]);

  useEffect(() => {
    if (revealed || pendingCount > 0 || inflight > 0) return;
    let cancelled = false;
    const idle = () => !cancelled && pending.current === 0 && inflightCount() === 0;
    const timer = setTimeout(() => {
      if (!idle() || !pageRef.current) return;
      void imagesLoaded(pageRef.current).then(() => {
        if (idle()) setRevealed(true);
      });
    }, SETTLE_MS);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [pendingCount, inflight, revealed]);

  useEffect(() => {
    const timer = setTimeout(() => setRevealed(true), MAX_WAIT_MS);
    return () => clearTimeout(timer);
  }, []);

  return (
    <PageReadyContext.Provider value={registry}>
      {!revealed && <p className="loading page-loading">{t("common.loading")}</p>}
      <div
        ref={pageRef}
        className={revealed ? undefined : "page-pending"}
        aria-hidden={!revealed || undefined}
      >
        {children}
      </div>
    </PageReadyContext.Provider>
  );
}

/** Holds the surrounding page back while `loading` is true. Pass the
 *  first-load condition only (e.g. `!data && !error`), so an error still
 *  reveals the page. A no-op outside a PageReadyGate. */
export function usePageLoading(loading: boolean): void {
  const registry = useContext(PageReadyContext);
  // Layout effect: registers before the gate's own (passive) settle check
  // runs for the same commit.
  useLayoutEffect(() => {
    if (!loading || !registry) return;
    return registry.add();
  }, [loading, registry]);
}
