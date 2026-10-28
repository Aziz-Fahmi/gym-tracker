import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { AdminAuditEntryDto, getAdminAuditFeed } from "../api";
import { BackButton } from "../components/BackButton";
import { formatDateEU } from "../lib/dateFormat";

function who(u: { handle: string | null; name: string | null; email: string }) {
  return u.name || (u.handle ? `@${u.handle}` : u.email);
}

// New — previously there was no global view of admin edits, only a
// per-user history on AdminUserDetail. This is the feed backing the
// dashboard's "Audit log" card, up to the 200 most recent edits.
export default function AdminAuditLog() {
  const navigate = useNavigate();
  const [entries, setEntries] = useState<AdminAuditEntryDto[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    getAdminAuditFeed()
      .then(setEntries)
      .catch((e) => setError((e as Error).message));
  }, []);

  return (
    <div className="min-h-screen px-4 pb-10 max-w-lg mx-auto flex flex-col gap-4" style={{ background: "var(--color-bg)", color: "var(--color-text)" }}>
      <div className="flex items-center gap-3 pt-3">
        <BackButton variant="plain" />
        <div className="text-2xl font-semibold" style={{ fontFamily: "var(--font-display)" }}>
          Audit log
        </div>
      </div>

      {error && (
        <p className="text-sm" style={{ color: "var(--danger)" }}>
          {error}
        </p>
      )}

      {!entries && !error && (
        <p className="text-sm" style={{ color: "var(--color-neutral-500)" }}>
          Loading…
        </p>
      )}

      {entries?.length === 0 && (
        <p className="text-sm" style={{ color: "var(--color-neutral-500)" }}>
          No admin edits yet.
        </p>
      )}

      <div className="flex flex-col gap-2">
        {entries?.map((entry) => (
          <div
            key={entry.id}
            onClick={() => navigate(`/settings/admin/users/${entry.target.id}`)}
            className="rounded-[14px] px-3.5 py-2.5 cursor-pointer"
            style={{ background: "var(--color-surface)" }}
          >
            <div className="text-sm">
              <span className="font-semibold">{who(entry.admin)}</span>
              <span style={{ color: "var(--color-neutral-500)" }}> changed </span>
              <span className="font-semibold">{entry.field}</span>
              <span style={{ color: "var(--color-neutral-500)" }}> on </span>
              <span className="font-semibold">{who(entry.target)}</span>
            </div>
            <div className="text-[12px] mt-0.5 truncate" style={{ color: "var(--color-neutral-500)" }}>
              {(entry.oldValue ?? "—")} → {(entry.newValue ?? "—")}
            </div>
            <div className="text-[11px] mt-0.5" style={{ color: "var(--color-neutral-600)" }}>
              {formatDateEU(entry.createdAt)}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
