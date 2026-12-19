import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { CaretRight, CheckCircle, HeartStraight, Lock, UsersThree } from "@phosphor-icons/react";
import { BackButton } from "../components/BackButton";
import { Nav } from "../components/Nav";
import { PremiumBadge } from "../components/PremiumBadge";
import { getUser } from "../api";
import { SegmentBar } from "../components/SegmentBar";
import { computeBodybuildingHealth } from "../lib/bodybuildingHealth";
import { assignBodybuildingWeeks, realCurrentBbWeek } from "../lib/bodybuildingWeeks";
import { usePremiumStatus } from "../lib/premium";
import { useActiveWorkoutBar } from "../lib/useActiveWorkoutBar";
import { useBodybuildingPlan } from "../lib/useBodybuildingPlan";

// Entry point for the coached Bodybuilding section — reached from
// WorkoutHub's Plan Builder sheet (self-service), or from AdminUserDetail's
// "View bodybuilding progress" link (?forUserId=, read-only, no
// impersonation needed — see lib/useBodybuildingPlan). A premium user
// doesn't generate their own plan here, I build and attach one to them via
// AdminUserDetail's "Create split"/"tap to edit" (CreateRoutine's forUserId
// handling) and track their progress from here, the same relationship as an
// in-person coach. This page is the summary card, same role as
// PowerSplitHub's: shows the current block (week progress, days-done,
// compliance trend) right here, tapping it is what goes to Weeks — it does
// NOT auto-redirect there, same reasoning as Power Split never auto-jumping
// into a block's Day view.
export default function BodybuildingHub() {
  const navigate = useNavigate();
  const hasFloatingBar = useActiveWorkoutBar();
  const { isPremium, premiumTrack, loading: premiumLoading } = usePremiumStatus();
  const [isAdmin, setIsAdmin] = useState(false);
  const [selfCheckLoading, setSelfCheckLoading] = useState(true);
  const { program, sessions, loading: planLoading, error, forUserId, forUserName, isReadOnly } = useBodybuildingPlan();

  useEffect(() => {
    getUser()
      .then((u) => setIsAdmin(u.isAdmin))
      .catch(() => {})
      .finally(() => setSelfCheckLoading(false));
  }, []);

  const qs = forUserId ? `?forUserId=${forUserId}` : "";
  const navState = forUserName ? { state: { forUserName } } : undefined;

  const loading = isReadOnly ? planLoading : premiumLoading || selfCheckLoading;
  const gated = !isReadOnly && (!isPremium || (!isAdmin && premiumTrack !== "bodybuilding" && premiumTrack !== "both"));

  const days = program?.weeks[0]?.days ?? [];
  const assignment = useMemo(
    () => (program ? assignBodybuildingWeeks(sessions, program.id, days.map((d) => d.id)) : []),
    [program, sessions, days]
  );
  // realCurrentBbWeek/assignBodybuildingWeeks track completion regardless of
  // whether the program has a fixed length (blockWeeks) — a flat/indefinite
  // plan still cycles through "weeks" of completed days, it just never caps.
  // This used to be gated on `program.blockWeeks != null`, which meant a flat
  // plan's Hub card never showed any completed-day/current-day info at all —
  // reading as empty/inert even after days had actually been logged.
  const currentWeek = program ? realCurrentBbWeek(assignment, program.blockWeeks ?? null) : null;
  const blockWeek = program?.blockWeeks != null ? currentWeek : null;
  // Only for flat/indefinite plans — a fixed-length block already shows
  // "Week N of Y" + a segment bar, so this would be redundant there. A flat
  // plan has no such denominator, so right after a week closes and the days
  // reset for the next cycle, this is the only trace that progress carried
  // over instead of the card just looking untouched.
  const lastCompletedWeekNumber = blockWeek == null && currentWeek != null && currentWeek > 1 ? currentWeek - 1 : null;

  const doneDayIdsThisWeek =
    currentWeek != null ? new Set(assignment.find((w) => w.weekNumber === currentWeek)?.sessionByDay.keys() ?? []) : null;
  // The one "current day" row the card shows, same role as Power Split's
  // "Day X of 4" — the first day this week not yet done, or Day 1 if the
  // week is fresh or every day's already done.
  const currentDay = doneDayIdsThisWeek ? days.find((d) => !doneDayIdsThisWeek.has(d.id)) ?? days[0] ?? null : null;

  // Weekly compliance trend across the whole plan — same signal Block
  // Health shows per exercise, rolled up into one line so it fits on this
  // summary card without needing to open Block Health first.
  const weeklyCompliance = useMemo(() => {
    if (!program) return [];
    const health = computeBodybuildingHealth(program, sessions);
    const maxWeeks = Math.max(0, ...health.map((h) => h.weeks.length));
    const points: { weekNumber: number; rate: number }[] = [];
    for (let i = 0; i < maxWeeks; i++) {
      let met = 0;
      let total = 0;
      for (const h of health) {
        const w = h.weeks[i];
        if (!w) continue;
        total += w.sets.length;
        met += w.sets.filter((s) => s.met).length;
      }
      if (total > 0) points.push({ weekNumber: i + 1, rate: met / total });
    }
    return points;
  }, [program, sessions]);

  return (
    <div
      className={`min-h-screen px-4 ${hasFloatingBar ? "pb-[184px]" : "pb-28"} max-w-lg mx-auto flex flex-col gap-5 animate-gt-page`}
      style={{ background: "var(--color-bg)", color: "var(--color-text)" }}
    >
      <Nav />
      <div className="flex items-center gap-3 pt-3">
        <BackButton variant="plain" />
        <div className="flex-1 flex items-center gap-1.5 text-2xl font-semibold" style={{ fontFamily: "var(--font-display)" }}>
          Bodybuilding {!isReadOnly && <PremiumBadge compact />}
        </div>
      </div>

      {isReadOnly && forUserName && (
        <div className="rounded-xl px-3 py-2 text-xs font-semibold" style={{ background: "var(--color-neutral-900)", color: "var(--color-neutral-400)" }}>
          Viewing {forUserName}'s plan — read-only
        </div>
      )}

      {loading ? (
        <p className="text-sm" style={{ color: "var(--color-neutral-500)" }}>
          Loading…
        </p>
      ) : gated ? (
        <EmptyState
          icon={<Lock size={22} />}
          title="Premium coaching only"
          text={
            isPremium
              ? "Your premium account is on the Powerlifting Split track, not Bodybuilding — ask me to switch it if that's what you want instead."
              : "This section is for people I'm personally coaching — upgrade to premium to be considered."
          }
        />
      ) : !isReadOnly && isAdmin && !program ? (
        <EmptyState
          icon={<UsersThree size={22} />}
          title="No plan of your own"
          text="Build a client's split from their account page (Admin → that user → Bodybuilding), or open their progress from the same page without needing to view this page as them."
        />
      ) : error ? (
        <p className="text-sm" style={{ color: "var(--danger)" }}>
          {error}
        </p>
      ) : program ? (
        <div className="flex flex-col gap-3">
          <div className="flex flex-col gap-1">
            <span className="text-lg font-semibold">{program.name}</span>
            {program.description && (
              <span className="text-sm" style={{ color: "var(--color-neutral-400)" }}>
                {program.description}
              </span>
            )}
          </div>

          {lastCompletedWeekNumber != null && (
            <div className="flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold" style={{ background: "color-mix(in oklab, var(--neon) 14%, transparent)", color: "var(--neon)" }}>
              <CheckCircle size={14} weight="fill" />
              Week {lastCompletedWeekNumber} complete — now on a fresh week
            </div>
          )}

          <div
            className="rounded-2xl p-3.5 flex flex-col gap-3"
            style={{ background: "linear-gradient(135deg, color-mix(in oklab, var(--neon) 14%, var(--color-neutral-900)), var(--color-neutral-900))" }}
          >
            <button
              onClick={() =>
                navigate(
                  program.blockWeeks != null ? `/workout/bodybuilding/weeks${qs}` : `/workout/bodybuilding/week/${currentWeek ?? 1}${qs}`,
                  navState
                )
              }
              className="flex items-center justify-between text-left"
            >
              <span className="text-sm font-semibold">
                {blockWeek != null ? `Week ${blockWeek} of ${program.blockWeeks}` : currentWeek != null ? `Week ${currentWeek}` : "Open this week's plan"}
              </span>
              <CaretRight size={14} color="var(--color-neutral-600)" />
            </button>

            {blockWeek != null && <SegmentBar total={program.blockWeeks as number} filled={blockWeek} dimCurrent />}

            {currentDay != null && (
              <div className="flex items-center justify-between rounded-xl px-3 py-2" style={{ background: "var(--color-neutral-850, var(--color-bg))" }}>
                <span className="text-xs font-semibold">
                  Day {currentDay.dayNumber} of {days.length}
                </span>
                <span className="text-xs" style={{ color: "var(--color-neutral-500)" }}>
                  {currentDay.label && currentDay.label !== `Day ${currentDay.dayNumber}`
                    ? currentDay.label
                    : `${(currentDay.exerciseSlots ?? []).length} exercises`}
                </span>
              </div>
            )}

            {weeklyCompliance.length > 0 && <CompliancePulse points={weeklyCompliance} />}

            <button
              onClick={() => navigate(`/workout/bodybuilding/health${qs}`, navState)}
              className="flex items-center gap-2.5 rounded-xl px-3 py-2.5 text-left"
              style={{ background: "var(--color-neutral-850, var(--color-bg))" }}
            >
              <span className="w-7 h-7 rounded-full flex items-center justify-center shrink-0" style={{ background: "color-mix(in oklab, var(--neon) 20%, transparent)", color: "var(--neon)" }}>
                <HeartStraight size={14} weight="fill" />
              </span>
              <span className="flex-1 text-xs font-semibold">Block Health</span>
              <CaretRight size={13} color="var(--color-neutral-600)" />
            </button>
          </div>

          {/* Flat plans (no block length) have no Weeks list to open, so
              their days stay listed here — block plans show only the
              current-block card above, same as Power Split's Hub never
              listing every day on its own screen. */}
          {blockWeek == null && (
            <div className="flex flex-col gap-2 opacity-80">
              {days.map((day) => {
                const done = doneDayIdsThisWeek?.has(day.id) ?? false;
                return (
                  <div key={day.id} className="rounded-2xl px-3.5 py-2.5 flex items-center justify-between" style={{ background: "var(--color-surface)" }}>
                    <span className="flex items-center gap-1.5 text-sm font-medium">
                      {done && <CheckCircle size={14} weight="fill" color="var(--neon)" />}
                      {day.label || `Day ${day.dayNumber}`}
                    </span>
                    <span className="text-xs" style={{ color: "var(--color-neutral-500)" }}>
                      {(day.exerciseSlots ?? []).length} exercise{(day.exerciseSlots ?? []).length === 1 ? "" : "s"}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      ) : (
        <EmptyState
          icon={<UsersThree size={22} />}
          title="No plan yet"
          text={isReadOnly ? "I haven't built this client's bodybuilding plan yet." : "I'll set up your bodybuilding plan here once we've talked — check back after that."}
        />
      )}
    </div>
  );
}

// Tiny weekly-compliance line, compact enough for the Hub's summary card —
// Block Health has the real per-exercise detail; this is just "how's it
// trending overall" at a glance.
function CompliancePulse({ points }: { points: { weekNumber: number; rate: number }[] }) {
  const WIDTH = 280;
  const HEIGHT = 40;
  const PAD = { top: 8, right: 10, bottom: 10, left: 10 };
  const innerW = WIDTH - PAD.left - PAD.right;
  const innerH = HEIGHT - PAD.top - PAD.bottom;
  const x = (i: number) => PAD.left + (points.length > 1 ? (i / (points.length - 1)) * innerW : innerW / 2);
  const y = (rate: number) => PAD.top + innerH - rate * innerH;
  const path = points.map((p, i) => `${i === 0 ? "M" : "L"}${x(i)},${y(p.rate)}`).join(" ");
  const last = points[points.length - 1];
  const colorFor = (rate: number) => (rate >= 0.8 ? "var(--neon)" : rate >= 0.5 ? "#e8b84b" : "var(--danger)");

  return (
    <div className="rounded-xl px-3 py-2" style={{ background: "var(--color-neutral-850, var(--color-bg))" }}>
      <div className="flex items-center justify-between mb-0.5">
        <span className="text-[10px] font-medium" style={{ color: "var(--color-neutral-500)" }}>
          Compliance trend
        </span>
        <span className="text-[10px] font-semibold" style={{ color: colorFor(last.rate) }}>
          {Math.round(last.rate * 100)}% this week
        </span>
      </div>
      <svg viewBox={`0 0 ${WIDTH} ${HEIGHT}`} className="w-full" role="img" aria-label="Weekly compliance trend">
        <path d={path} fill="none" stroke="var(--neon)" strokeWidth={2} />
        {points.map((p, i) => (
          <circle key={p.weekNumber} cx={x(i)} cy={y(p.rate)} r={2.5} fill={colorFor(p.rate)} />
        ))}
      </svg>
    </div>
  );
}

function EmptyState({ icon, title, text }: { icon: React.ReactNode; title: string; text: string }) {
  return (
    <div className="flex flex-col items-center text-center gap-3 rounded-2xl p-6 mt-6" style={{ background: "var(--color-surface)" }}>
      <span className="w-12 h-12 rounded-full flex items-center justify-center" style={{ background: "color-mix(in oklab, var(--neon) 16%, transparent)", color: "var(--neon)" }}>
        {icon}
      </span>
      <span className="text-base font-semibold">{title}</span>
      <span className="text-sm leading-snug" style={{ color: "var(--color-neutral-400)" }}>
        {text}
      </span>
    </div>
  );
}
