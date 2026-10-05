import { useEffect, useState, type ReactNode } from "react";
import { Navigate } from "react-router-dom";
import { api } from "../lib/api";
import { decodeClaims, getIdToken, isAdmin as isAdminClaim } from "../lib/auth";
import { t } from "../i18n";

// Route guard for pages only Facilitators (a Leader of any group) and
// Admins use - the Topics catalog. `adminOnly` narrows it to Admins
// (adding/editing topics). A plain Member who follows an old link or types
// the URL lands back on Home; the API refuses them too (GET /topic-catalog
// 403s), this just avoids showing a page that can't load. Wrap it inside
// RequireAuth, which handles the signed-out case.
export function RequireFacilitator({
  children,
  adminOnly = false,
}: {
  children: ReactNode;
  adminOnly?: boolean;
}) {
  const token = getIdToken();
  const admin = token ? isAdminClaim(decodeClaims(token)) : false;
  // null = still checking (Admins never need the check).
  const [facilitator, setFacilitator] = useState<boolean | null>(admin ? true : null);

  useEffect(() => {
    if (admin || adminOnly) return;
    api
      .getMyLeaderships()
      .then((ids) => setFacilitator(ids.length > 0))
      .catch(() => setFacilitator(false));
  }, [admin, adminOnly]);

  if (admin) return <>{children}</>;
  if (adminOnly || facilitator === false) return <Navigate to="/" replace />;
  if (facilitator === null) {
    return (
      <div className="page">
        <p className="loading">{t("common.loading")}</p>
      </div>
    );
  }
  return <>{children}</>;
}
