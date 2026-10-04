import type { ReactNode } from "react";
import { Navigate } from "react-router-dom";
import { getIdToken, SIGN_IN_PATH } from "../lib/auth";

export function RequireAuth({ children }: { children: ReactNode }) {
  if (!getIdToken()) return <Navigate to={SIGN_IN_PATH} replace />;
  return <>{children}</>;
}
