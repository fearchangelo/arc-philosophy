import { useEffect, useState, type ReactNode } from "react";
import { Navigate } from "react-router-dom";
import { api } from "../lib/api";
import { decodeClaims, getIdToken, isAdmin as isAdminClaim } from "../lib/auth";
import { t } from "../i18n";
import { usePageLoading } from "../lib/pageReady";

// Route guard for pages only Facilitators (a Leader of any group) and
// Admins use - the Topics catalog, including adding/editing entries in
// it. A plain Member who follows an old link or types the URL lands back
// on Home; the API refuses them too (GET /topic-catalog 403s), this just
// avoids showing a page that can't load. Wrap it inside RequireAuth,
// which handles the signed-out case.
export function RequireFacilitator({ children }: { children: ReactNode }) {
  const token = getIdToken();
  const admin = token ? isAdminClaim(decodeClaims(token)) : false;
  // null = still checking (Admins never need the check).
  const [facilitator, setFacilitator] = useState<boolean | null>(admin ? true : null);

  useEffect(() => {
    if (admin) return;
    api
      .getMyLeaderships()
      .then((ids) => setFacilitator(ids.length > 0))
      .catch(() => setFacilitator(false));
  }, [admin]);

  usePageLoading(facilitator === null);
  if (admin) return <>{children}</>;
  if (facilitator === false) return <Navigate to="/" replace />;
  if (facilitator === null) {
    return (
      <div className="page">
        <p className="loading">{t("common.loading")}</p>
      </div>
    );
  }
  return <>{children}</>;
}
