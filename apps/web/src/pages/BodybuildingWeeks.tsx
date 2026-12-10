import { useMemo } from "react";
import { useNavigate } from "react-router-dom";
import { CalendarCheck, CaretRight, CheckCircle, HeartStraight, Moon } from "@phosphor-icons/react";
import { BackButton } from "../components/BackButton";
import { Nav } from "../components/Nav";
import { assignBodybuildingWeeks, isBodybuildingDeloadWeek } from "../lib/bodybuildingWeeks";
import { useActiveWorkoutBar } from "../lib/useActiveWorkoutBar";
import { useBodybuildingPlan } from "../lib/useBodybuildingPlan";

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
  const totalWeeks = program?.blockWeeks ?? null;

  const assignment = useMemo(
    () => (program ? assignBodybuildingWeeks(sessions, program.id, days.map((d) => d.id)) : []),
    [program, sessions, days]
  );

  function doneCountForWeek(weekNumber: number): number {
    return assignment.find((w) => w.weekNumber === weekNumber)?.sessionByDay.size ?? 0;
  }

  return (
    <div
      className={`min-h-screen px-4 ${hasFloatingBar ? "pb-[184px]" : "pb-28"} max-w-lg mx-auto flex flex-col gap-4 animate-gt-page`}
      style={{ background: "var(--color-bg)", color: "var(--color-text)" }}
    >
      <Nav />
      <div className="flex items-center gap-2 pt-3">
        {/* Plain history-back, not a fixed `to` — this page is always
            reached by a real push (self-service from BodybuildingHub, coach
            mode from AdminSplitsSection's "View progress"), so whatever's
            actually behind it in history is always right. A fixed `to` here
            used to push a fresh entry every time instead of popping, which
            — same bug as PowerSplitHub's coach-mode entry point — turned
            into an infinite ping-pong between this page and whatever the
            fixed destination was. See AdminUserPremium.tsx's back button for
            the fuller writeup of the failure mode. */}
        <BackButton variant="plain" />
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
                  isDeload={isBodybuildingDeloadWeek(w, totalWeeks)}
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

function WeekRow({
  weekNumber,
  totalDays,
  done,
  isDeload,
  onClick,
}: {
  weekNumber: number;
  totalDays: number;
  done: number;
  isDeload: boolean;
  onClick: () => void;
}) {
  const complete = totalDays > 0 && done === totalDays;
  // Same blue tint Power Split's deload row uses, to read as "a different
  // kind of week" at a glance rather than just another neon progress card.
  const tint = isDeload ? "#5b9bf7" : "var(--neon)";
  return (
    <button
      onClick={onClick}
      className="flex flex-col gap-2.5 p-3.5 rounded-2xl text-left"
      style={{ background: `linear-gradient(135deg, color-mix(in oklab, ${tint} 14%, var(--color-neutral-900)), var(--color-neutral-900))` }}
    >
      <div className="flex items-center gap-3">
        <span className="w-9 h-9 rounded-full flex items-center justify-center shrink-0" style={{ background: `color-mix(in oklab, ${tint} 20%, transparent)`, color: tint }}>
          {isDeload ? <Moon size={16} weight="fill" /> : <CalendarCheck size={16} weight="bold" />}
        </span>
        <span className="flex-1 flex flex-col gap-0.5 min-w-0">
          <span className="text-sm font-semibold">{isDeload ? "Deload week" : `Week ${weekNumber}`}</span>
          <span className="text-xs" style={{ color: "var(--color-neutral-500)" }}>
            {totalDays === 0 ? "No days yet" : complete ? `All ${totalDays} days done` : `${done}/${totalDays} days done`}
          </span>
        </span>
        {complete && <CheckCircle size={16} weight="fill" color={tint} />}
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
