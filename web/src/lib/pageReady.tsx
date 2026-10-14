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

// Holds a page back until every piece of data it (and the panels inside
// it) loads on arrival is in, then shows it all at once - instead of the
// page painting section by section as each request lands, with the layout
// jumping around under the user.
//
// Each page/panel declares its own initial load with usePageLoading(); the
// gate renders the page hidden (so those loads still run) behind a single
// loading line until none are pending. Only the first reveal is gated:
// later refreshes (chat polling, filters, "show more") update in place.

const MAX_WAIT_MS = 10_000; // reveal anyway, rather than strand the user on a slow request
const SETTLE_MS = 50; // lets panels that mount once their parent's data arrives register in turn

interface Registry {
  add(): () => void;
}

const PageReadyContext = createContext<Registry | null>(null);

export function PageReadyGate({ children }: { children: ReactNode }) {
  const pending = useRef(0);
  const [pendingCount, setPendingCount] = useState(0);
  const [revealed, setRevealed] = useState(false);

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
    if (revealed || pendingCount > 0) return;
    const timer = setTimeout(() => {
      if (pending.current === 0) setRevealed(true);
    }, SETTLE_MS);
    return () => clearTimeout(timer);
  }, [pendingCount, revealed]);

  useEffect(() => {
    const timer = setTimeout(() => setRevealed(true), MAX_WAIT_MS);
    return () => clearTimeout(timer);
  }, []);

  return (
    <PageReadyContext.Provider value={registry}>
      {!revealed && <p className="loading">{t("common.loading")}</p>}
      <div className={revealed ? undefined : "page-pending"} aria-hidden={!revealed || undefined}>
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
