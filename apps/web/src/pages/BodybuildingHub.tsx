import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { CaretRight, HeartStraight, Lock, UsersThree } from "@phosphor-icons/react";
import { BackButton } from "../components/BackButton";
import { Nav } from "../components/Nav";
import { PremiumBadge } from "../components/PremiumBadge";
import { getUser } from "../api";
import { SegmentBar } from "../components/SegmentBar";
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
// in-person coach. This page is the summary card; Weeks/Day/Sheet/Health are
// separate screens (same structure as Power Split's Hub/Weeks/Block/Sheet/
// Health), reached from the buttons below.
export default function BodybuildingHub() {
  const navigate = useNavigate();
  const hasFloatingBar = useActiveWorkoutBar();
  const { isPremium, premiumTrack, loading: premiumLoading } = usePremiumStatus();
  const [isAdmin, setIsAdmin] = useState(false);
  const [selfCheckLoading, setSelfCheckLoading] = useState(true);
  const { program, loading: planLoading, error, forUserId, forUserName, isReadOnly } = useBodybuildingPlan();

  useEffect(() => {
    getUser()
      .then((u) => setIsAdmin(u.isAdmin))
      .catch(() => {})
      .finally(() => setSelfCheckLoading(false));
  }, []);

  const qs = forUserId ? `?forUserId=${forUserId}` : "";
  const navState = forUserName ? { state: { forUserName } } : undefined;

  const dataLoading = isReadOnly ? planLoading : premiumLoading || selfCheckLoading;
  const gated = !isReadOnly && (!isPremium || (!isAdmin && premiumTrack !== "bodybuilding" && premiumTrack !== "both"));
  const redirectingToWeeks = !dataLoading && !gated && program?.blockWeeks != null;
  // Folded into `loading` so the Hub body never paints on the frame where we
  // already know we're about to navigate away — only the redirect effect
  // below, not this render, should be the thing that's visible.
  const loading = dataLoading || redirectingToWeeks;

  // A block plan has its own Weeks list (same role as Power Split's) — this
  // Hub screen would just be a redundant extra tap in front of it, so skip
  // straight there. Flat plans (blockWeeks == null) have no weeks to list,
  // so they stay on this screen.
  useEffect(() => {
    if (redirectingToWeeks) {
      navigate(`/workout/bodybuilding/weeks${qs}`, { replace: true, ...navState });
    }
  }, [redirectingToWeeks, qs]);

  const days = program?.weeks[0]?.days ?? [];
  const blockWeek =
    program?.blockWeeks != null && program.blockStartedAt
      ? Math.min(program.blockWeeks, Math.floor((Date.now() - new Date(program.blockStartedAt).getTime()) / (7 * 24 * 60 * 60 * 1000)) + 1)
      : null;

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

          <button
            onClick={() =>
              navigate(program.blockWeeks != null ? `/workout/bodybuilding/weeks${qs}` : `/workout/bodybuilding/week/1${qs}`, navState)
            }
            className="flex flex-col gap-2.5 p-3.5 rounded-2xl text-left"
            style={{ background: "linear-gradient(135deg, color-mix(in oklab, var(--neon) 14%, var(--color-neutral-900)), var(--color-neutral-900))" }}
          >
            {blockWeek != null ? (
              <>
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold" style={{ color: "var(--color-neutral-400)" }}>
                    Week {blockWeek} of {program.blockWeeks}
                  </span>
                  <CaretRight size={14} color="var(--color-neutral-600)" />
                </div>
                <SegmentBar total={program.blockWeeks as number} filled={blockWeek} dimCurrent />
              </>
            ) : (
              <div className="flex items-center justify-between">
                <span className="text-sm font-semibold">Open this week's plan</span>
                <CaretRight size={14} color="var(--color-neutral-600)" />
              </div>
            )}
          </button>

          <div className="flex flex-col gap-2 opacity-80">
            {days.map((day) => (
              <div key={day.id} className="rounded-2xl px-3.5 py-2.5 flex items-center justify-between" style={{ background: "var(--color-surface)" }}>
                <span className="text-sm font-medium">{day.label || `Day ${day.dayNumber}`}</span>
                <span className="text-xs" style={{ color: "var(--color-neutral-500)" }}>
                  {(day.exerciseSlots ?? []).length} exercise{(day.exerciseSlots ?? []).length === 1 ? "" : "s"}
                </span>
              </div>
            ))}
          </div>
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
