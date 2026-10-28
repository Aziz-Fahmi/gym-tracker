import { ReactNode, useEffect, useState } from "react";
import { Navigate } from "react-router-dom";
import { getUser } from "../api";

// Wraps every /settings/admin/* route. Without this, a non-admin hitting
// one of these URLs directly used to just see a raw 403 from the failed
// fetch instead of being routed back to somewhere sane.
export function AdminGuard({ children }: { children: ReactNode }) {
  const [state, setState] = useState<"checking" | "allowed" | "denied">("checking");

  useEffect(() => {
    getUser()
      .then((u) => setState(u.isAdmin ? "allowed" : "denied"))
      .catch(() => setState("denied"));
  }, []);

  if (state === "checking") return null;
  if (state === "denied") return <Navigate to="/settings" replace />;
  return <>{children}</>;
}
