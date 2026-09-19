import type { ReactNode } from "react";
import { Navigate } from "react-router-dom";
import { getIdToken } from "../lib/auth";

export function RequireAuth({ children }: { children: ReactNode }) {
  if (!getIdToken()) return <Navigate to="/login" replace />;
  return <>{children}</>;
}
