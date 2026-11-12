import { useNavigate } from "react-router-dom";
import { CalendarCheck, CaretRight, CheckCircle, HeartStraight } from "@phosphor-icons/react";
import { BackButton } from "../components/BackButton";
import { Nav } from "../components/Nav";
import { useActiveWorkoutBar } from "../lib/useActiveWorkoutBar";
import { useBodybuildingPlan } from "../lib/useBodybuildingPlan";

const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

// Block-level home screen for a Bodybuilding coaching split, same role as
// PowerSplitWeeks — lists every week of the block as a card with a
// days-done readout, tapping goes to that week's Day view. Only reachable
// when the plan actually has a block length set (see BodybuildingHub); a
// flat/indefinite plan has no "weeks" to list.
export default function BodybuildingWeeksPage() {
  const navigate = useNavigate();
  const hasFloatingBar = useActiveWorkoutBar();
  const { program, sessions, loading, error, forUserId, forUserName, isReadOnly } = useBodybuildingPlan();

  const qs = forUserId ? `?forUserId=${forUserId}` : "";
  const navState = forUserName ? { state: { forUserName } } : undefined;

  const days = program?.weeks[0]?.days ?? [];
  const startIso = program?.blockStartedAt ?? program?.createdAt ?? null;
  const totalWeeks = program?.blockWeeks ?? null;

  function doneCountForWeek(weekNumber: number): number {
    if (!startIso) return 0;
    const start = new Date(startIso).getTime() + (weekNumber - 1) * WEEK_MS;
    const end = start + WEEK_MS;
    const dayIdsDone = new Set(
      sessions
        .filter((s) => s.status === "completed" && s.programDayId && new Date(s.date).getTime() >= start && new Date(s.date).getTime() < end)
        .map((s) => s.programDayId)
    );
    return days.filter((d) => dayIdsDone.has(d.id)).length;
  }

  return (
    <div
      className={`min-h-screen px-4 ${hasFloatingBar ? "pb-[184px]" : "pb-28"} max-w-lg mx-auto flex flex-col gap-4 animate-gt-page`}
      style={{ background: "var(--color-bg)", color: "var(--color-text)" }}
    >
      <Nav />
      <div className="flex items-center gap-2 pt-3">
        <BackButton variant="plain" to={forUserId ? `/settings/admin/users/${forUserId}` : "/workout"} />
        <div className="flex-1 flex flex-col min-w-0">
          <span className="text-[11px] font-semibold uppercase tracking-wide" style={{ color: "var(--color-accent)" }}>
            Bodybuilding
          </span>
          <span className="text-xl font-semibold truncate" style={{ fontFamily: "var(--font-display)" }}>
            {program?.name ?? "Weeks"}
          </span>
        </div>
      </div>

      {isReadOnly && forUserName && (
        <div className="rounded-xl px-3 py-2 text-xs font-semibold" style={{ background: "var(--color-neutral-900)", color: "var(--color-neutral-400)" }}>
          Viewing {forUserName}'s plan — read-only
        </div>
      )}

      {error && (
        <p className="text-sm" style={{ color: "var(--danger)" }}>
          {error}
        </p>
      )}

      {loading ? (
        <p className="text-sm" style={{ color: "var(--color-neutral-500)" }}>
          Loading…
        </p>
      ) : !program ? (
        <p className="text-sm" style={{ color: "var(--color-neutral-500)" }}>
          No plan assigned.
        </p>
      ) : (
        <>
          <button
            onClick={() => navigate(`/workout/bodybuilding/health${qs}`, navState)}
            className="flex items-center gap-2.5 rounded-xl px-3.5 py-2.5 text-left"
            style={{ background: "var(--color-neutral-900)" }}
          >
            <span className="w-7 h-7 rounded-full flex items-center justify-center shrink-0" style={{ background: "color-mix(in oklab, var(--neon) 20%, transparent)", color: "var(--neon)" }}>
              <HeartStraight size={14} weight="fill" />
            </span>
            <span className="flex-1 text-xs font-semibold">Block Health</span>
            <CaretRight size={13} color="var(--color-neutral-600)" />
          </button>

          {totalWeeks == null ? (
            <button
              onClick={() => navigate(`/workout/bodybuilding/week/1${qs}`, navState)}
              className="flex flex-col gap-2 p-3.5 rounded-2xl text-left"
              style={{ background: "linear-gradient(135deg, color-mix(in oklab, var(--neon) 14%, var(--color-neutral-900)), var(--color-neutral-900))" }}
            >
              <span className="text-sm font-semibold">Open plan</span>
              <span className="text-xs" style={{ color: "var(--color-neutral-500)" }}>
                This plan runs flat — same days every week, no fixed block length.
              </span>
            </button>
          ) : (
            <div className="flex flex-col gap-2">
              {Array.from({ length: totalWeeks }, (_, i) => i + 1).map((w) => (
                <WeekRow
                  key={w}
                  weekNumber={w}
                  totalDays={days.length}
                  done={doneCountForWeek(w)}
                  onClick={() => navigate(`/workout/bodybuilding/week/${w}${qs}`, navState)}
                />
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
}

function WeekRow({ weekNumber, totalDays, done, onClick }: { weekNumber: number; totalDays: number; done: number; onClick: () => void }) {
  const complete = totalDays > 0 && done === totalDays;
  const tint = "var(--neon)";
  return (
    <button
      onClick={onClick}
      className="flex flex-col gap-2.5 p-3.5 rounded-2xl text-left"
      style={{ background: `linear-gradient(135deg, color-mix(in oklab, ${tint} 14%, var(--color-neutral-900)), var(--color-neutral-900))` }}
    >
      <div className="flex items-center gap-3">
        <span className="w-9 h-9 rounded-full flex items-center justify-center shrink-0" style={{ background: `color-mix(in oklab, ${tint} 20%, transparent)`, color: tint }}>
          <CalendarCheck size={16} weight="bold" />
        </span>
        <span className="flex-1 flex flex-col gap-0.5 min-w-0">
          <span className="text-sm font-semibold">Week {weekNumber}</span>
          <span className="text-xs" style={{ color: "var(--color-neutral-500)" }}>
            {totalDays === 0 ? "No days yet" : complete ? `All ${totalDays} days done` : `${done}/${totalDays} days done`}
          </span>
        </span>
        {complete && <CheckCircle size={16} weight="fill" color="var(--neon)" />}
        <CaretRight size={14} color="var(--color-neutral-600)" />
      </div>
      {totalDays > 0 && (
        <div className="flex gap-1.5">
          {Array.from({ length: totalDays }, (_, i) => i + 1).map((d) => (
            <span key={d} className="flex-1 h-1.5 rounded-full" style={{ background: d <= done ? tint : "var(--color-neutral-800)" }} />
          ))}
        </div>
      )}
    </button>
  );
}
