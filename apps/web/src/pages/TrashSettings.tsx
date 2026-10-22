import { useEffect, useState } from "react";
import { ArrowCounterClockwise, Barbell, PersonSimpleRun, Trash } from "@phosphor-icons/react";
import { getTrash, restoreTrashItem, TrashData, TrashType } from "../api";
import { BackButton } from "../components/BackButton";
import { useT } from "../i18n/I18nContext";

// Settings > Trash — anything deleted from Profile/RoutinesManage in the last
// 30 days (routines, workouts, logged activities), restorable with one tap.
// See server's lib/trash.ts for the retention window and auto-purge.
export default function TrashSettings() {
  const { t } = useT();
  const [data, setData] = useState<TrashData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  function load() {
    getTrash().then(setData).catch((e) => setError(e.message));
  }

  useEffect(load, []);

  async function restore(type: TrashType, id: string) {
    setBusyId(id);
    try {
      await restoreTrashItem(type, id);
      load();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusyId(null);
    }
  }

  function subLabel(daysRemaining: number): string {
    return daysRemaining <= 0 ? t("trash.removedToday") : `${daysRemaining} ${daysRemaining === 1 ? t("trash.dayLeft") : t("trash.daysLeft")}`;
  }

  const isEmpty = data && data.programs.length === 0 && data.sessions.length === 0 && data.activityLogs.length === 0;

  return (
    <div className="min-h-screen px-4 pb-10 max-w-lg mx-auto flex flex-col gap-4" style={{ background: "var(--color-bg)", color: "var(--color-text)" }}>
      <div className="flex items-center gap-3 pt-3">
        <BackButton variant="plain" />
        <div className="text-2xl font-semibold" style={{ fontFamily: "var(--font-display)" }}>
          {t("trash.title")}
        </div>
      </div>
      <p className="text-sm" style={{ color: "var(--color-neutral-400)" }}>
        {t("trash.description")}
      </p>

      {error && (
        <p className="text-sm" style={{ color: "var(--danger)" }}>
          {error}
        </p>
      )}
      {!data && !error && (
        <p className="text-sm" style={{ color: "var(--color-neutral-500)" }}>
          {t("common.loading")}
        </p>
      )}
      {isEmpty && (
        <div className="flex flex-col items-center gap-2 py-12 text-center">
          <Trash size={28} style={{ color: "var(--color-neutral-600)" }} />
          <span className="text-sm" style={{ color: "var(--color-neutral-500)" }}>
            {t("trash.empty")}
          </span>
        </div>
      )}

      {data && data.programs.length > 0 && (
        <Section title={t("trash.routines")}>
          {data.programs.map((p) => (
            <Row
              key={p.id}
              title={p.name}
              sub={subLabel(p.daysRemaining)}
              busy={busyId === p.id}
              onRestore={() => restore("programs", p.id)}
              restoreLabel={t("trash.restore")}
              restoringLabel={t("trash.restoring")}
            />
          ))}
        </Section>
      )}

      {data && data.sessions.length > 0 && (
        <Section title={t("trash.workouts")}>
          {data.sessions.map((s) => (
            <Row
              key={s.id}
              icon={<Barbell size={16} weight="fill" color="var(--color-accent)" />}
              title={s.name ?? t("trash.freeformWorkout")}
              sub={`${new Date(s.date).toLocaleDateString()} · ${subLabel(s.daysRemaining)}`}
              busy={busyId === s.id}
              onRestore={() => restore("sessions", s.id)}
              restoreLabel={t("trash.restore")}
              restoringLabel={t("trash.restoring")}
            />
          ))}
        </Section>
      )}

      {data && data.activityLogs.length > 0 && (
        <Section title={t("trash.activities")}>
          {data.activityLogs.map((l) => (
            <Row
              key={l.id}
              icon={<PersonSimpleRun size={16} weight="fill" color="var(--color-accent)" />}
              title={l.activityName}
              sub={`${new Date(l.date).toLocaleDateString()} · ${subLabel(l.daysRemaining)}`}
              busy={busyId === l.id}
              onRestore={() => restore("activity-logs", l.id)}
              restoreLabel={t("trash.restore")}
              restoringLabel={t("trash.restoring")}
            />
          ))}
        </Section>
      )}
      <div className="h-2" />
    </div>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-1.5">
      <span className="text-[11px] tracking-[0.08em] uppercase" style={{ color: "var(--color-neutral-500)" }}>
        {title}
      </span>
      <div className="rounded-[20px] overflow-hidden" style={{ background: "var(--color-surface)" }}>
        {children}
      </div>
    </div>
  );
}

function Row({
  icon,
  title,
  sub,
  busy,
  onRestore,
  restoreLabel,
  restoringLabel,
}: {
  icon?: React.ReactNode;
  title: string;
  sub: string;
  busy: boolean;
  onRestore: () => void;
  restoreLabel: string;
  restoringLabel: string;
}) {
  return (
    <div className="flex items-center gap-3 px-4 py-3" style={{ borderTop: "1px solid var(--color-neutral-800)" }}>
      {icon && (
        <span className="w-8 h-8 rounded-full flex items-center justify-center shrink-0" style={{ background: "var(--color-neutral-900)" }}>
          {icon}
        </span>
      )}
      <div className="flex-1 min-w-0 flex flex-col gap-0.5">
        <span className="text-[15px] line-clamp-1">{title}</span>
        <span className="text-[12px]" style={{ color: "var(--color-neutral-500)" }}>
          {sub}
        </span>
      </div>
      <button
        onClick={onRestore}
        disabled={busy}
        className="h-9 px-3.5 rounded-full text-[13px] font-semibold flex items-center gap-1.5 shrink-0"
        style={{ background: "var(--color-neutral-900)", color: "var(--color-accent)" }}
      >
        <ArrowCounterClockwise size={14} weight="bold" /> {busy ? restoringLabel : restoreLabel}
      </button>
    </div>
  );
}
