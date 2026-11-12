import { useEffect, useState } from "react";
import { useLocation, useSearchParams } from "react-router-dom";
import { getAdminUser, getAdminUserSessions, getProgram, getUser, listSessions, ProgramDetail, SessionDto } from "../api";

// Shared by BodybuildingHub/Weeks/Week/Sheet/Health: resolves "whose plan am
// I looking at" once. Self-service (no ?forUserId=) reads the caller's own
// assigned plan; the admin read-only path (?forUserId=<client id>, reached
// from AdminUserDetail's "View bodybuilding progress" link, no impersonation
// needed) reads the client's instead, via the admin-scoped endpoints. Every
// page that needs the plan+sessions uses this instead of re-deriving which
// fetch path to take.
export function useBodybuildingPlan() {
  const [searchParams] = useSearchParams();
  const location = useLocation();
  const forUserId = searchParams.get("forUserId");
  const forUserName = (location.state as { forUserName?: string } | null)?.forUserName ?? null;

  const [program, setProgram] = useState<ProgramDetail | null>(null);
  const [sessions, setSessions] = useState<SessionDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);

    async function load() {
      const programId = forUserId ? (await getAdminUser(forUserId)).bodybuildingProgram?.id ?? null : (await getUser()).bodybuildingProgramId;
      if (!programId) {
        if (!cancelled) {
          setProgram(null);
          setSessions([]);
        }
        return;
      }
      const [p, s] = await Promise.all([
        getProgram(programId),
        forUserId ? getAdminUserSessions(forUserId, { programId }) : listSessions({ programId }),
      ]);
      if (!cancelled) {
        setProgram(p);
        setSessions(s);
      }
    }

    load()
      .catch((e) => !cancelled && setError((e as Error).message))
      .finally(() => !cancelled && setLoading(false));

    return () => {
      cancelled = true;
    };
  }, [forUserId]);

  return { program, sessions, loading, error, forUserId, forUserName, isReadOnly: !!forUserId };
}
