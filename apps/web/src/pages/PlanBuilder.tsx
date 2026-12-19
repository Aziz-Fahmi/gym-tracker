import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Barbell, CaretRight, Lightning, Lock, MagicWand } from "@phosphor-icons/react";
import { BackButton } from "../components/BackButton";
import { Nav } from "../components/Nav";
import { SegmentBar } from "../components/SegmentBar";
import { getProgram, getPowerSplitBlock, getUser, listPowerSplitBlocks, listSessions, ProgramDetail, PsBlock, PsBlockSummary, SessionDto } from "../api";
import { computeBodybuildingHealth } from "../lib/bodybuildingHealth";
import { assignBodybuildingWeeks, realCurrentBbWeek } from "../lib/bodybuildingWeeks";
import { usePremiumStatus } from "../lib/premium";
import { DAY_FOCUS } from "../lib/powerSplitDisplay";
import { useActiveWorkoutBar } from "../lib/useActiveWorkoutBar";

// OHP isn't a tracked main lift anymore (see powerSplitDisplay.ts's
// NAMED_ACCESSORIES) — dropped from this mini TM grid, same as the Hub's.
const LIFT_FIELDS: { key: "squat" | "bench" | "deadlift"; label: string; half: keyof PsBlockSummary["maxes"] }[] = [
  { key: "squat", label: "Squat", half: "squatHalf" },
  { key: "bench", label: "Bench", half: "benchHalf" },
  { key: "deadlift", label: "Deadlift", half: "deadliftHalf" },
];

// One screen, two track banners — reached from WorkoutHub's "Plan Builder"
// card (every premium user now goes here first, including "both"-track
// accounts who used to skip straight to two separate hub cards). Each
// banner is one of three states: locked (this account's premiumTrack
// doesn't cover it), empty (covered, but no plan built yet — a coach hasn't
// gotten to it), or live (the same mini block-view card each Hub already
// shows — Week X of Y, current day, Block Health), so this is really just
// "see both at a glance" in front of the two real Hub screens, not a
// replacement for them.
export default function PlanBuilder() {
  const navigate = useNavigate();
  const hasFloatingBar = useActiveWorkoutBar();
  const { isPremium, premiumTrack, loading: premiumLoading } = usePremiumStatus();
  const [isAdmin, setIsAdmin] = useState(false);
  const [bbProgramId, setBbProgramId] = useState<string | null | undefined>(undefined);

  useEffect(() => {
    getUser()
      .then((u) => {
        setIsAdmin(u.isAdmin);
        setBbProgramId(u.bodybuildingProgramId);
      })
      .catch(() => setBbProgramId(null));
  }, []);

  const [psBlocks, setPsBlocks] = useState<PsBlockSummary[] | null>(null);
  useEffect(() => {
    listPowerSplitBlocks()
      .then(setPsBlocks)
      .catch(() => setPsBlocks([]));
  }, []);
  const psOpenBlock = psBlocks?.find((b) => !b.closedAt) ?? null;

  const [psDetail, setPsDetail] = useState<PsBlock | null>(null);
  useEffect(() => {
    if (!psOpenBlock) {
      setPsDetail(null);
      return;
    }
    getPowerSplitBlock(psOpenBlock.id)
      .then(setPsDetail)
      .catch(() => {});
  }, [psOpenBlock?.id]);

  const [psWeekInfo, setPsWeekInfo] = useState<{ pos: number; total: number } | null>(null);
  const [psCurrentDay, setPsCurrentDay] = useState<number | null>(null);

  // Real current week/day from logged progress, not from whichever week/day
  // Day/Sheet view last happened to have open — see the identical fix in
  // StartWorkout.tsx and PowerSplitHub.tsx.
  useEffect(() => {
    if (!psDetail) {
      setPsWeekInfo(null);
      setPsCurrentDay(null);
      return;
    }
    const block = psDetail;
    listSessions()
      .then((sessions) => {
        let weekNumber = block.weeks[0].weekNumber;
        let done = new Set<number>();
        for (const w of block.weeks) {
          const wDone = new Set<number>();
          for (const d of [1, 2, 3, 4]) {
            const name = `Day ${d} — Block ${block.blockNumber}, Week ${w.weekNumber}`;
            if (sessions.some((s) => s.status === "completed" && s.name === name)) wDone.add(d);
          }
          weekNumber = w.weekNumber;
          done = wDone;
          if (wDone.size < 4) break;
        }
        const idx = block.weeks.findIndex((w) => w.weekNumber === weekNumber);
        setPsWeekInfo({ pos: idx + 1, total: block.weeks.length });
        setPsCurrentDay([1, 2, 3, 4].find((d) => !done.has(d)) ?? 1);
      })
      .catch(() => {});
  }, [psDetail]);

  const [bbProgram, setBbProgram] = useState<ProgramDetail | null>(null);
  const [bbSessions, setBbSessions] = useState<SessionDto[]>([]);
  useEffect(() => {
    if (!bbProgramId) return;
    Promise.all([getProgram(bbProgramId), listSessions({ programId: bbProgramId })])
      .then(([p, s]) => {
        setBbProgram(p);
        setBbSessions(s);
      })
      .catch(() => {});
  }, [bbProgramId]);

  const bbDays = bbProgram?.weeks[0]?.days ?? [];
  const bbAssignment = useMemo(
    () => (bbProgram ? assignBodybuildingWeeks(bbSessions, bbProgram.id, bbDays.map((d) => d.id)) : []),
    [bbProgram, bbSessions, bbDays]
  );
  // See the identical fix in BodybuildingHub.tsx — realCurrentBbWeek works
  // fine for a flat/indefinite program (blockWeeks: null), it just doesn't
  // cap; gating this on blockWeeks != null hid all progress for flat plans.
  const bbCurrentWeek = bbProgram ? realCurrentBbWeek(bbAssignment, bbProgram.blockWeeks ?? null) : null;
  const bbBlockWeek = bbProgram?.blockWeeks != null ? bbCurrentWeek : null;
  const bbDoneDayIdsThisWeek =
    bbCurrentWeek != null ? new Set(bbAssignment.find((w) => w.weekNumber === bbCurrentWeek)?.sessionByDay.keys() ?? []) : null;
  const bbCurrentDay = bbDoneDayIdsThisWeek ? bbDays.find((d) => !bbDoneDayIdsThisWeek.has(d.id)) ?? bbDays[0] ?? null : null;

  const bbWeeklyCompliance = useMemo((): number | null => {
    if (!bbProgram) return null;
    const health = computeBodybuildingHealth(bbProgram, bbSessions);
    const maxWeeks = Math.max(0, ...health.map((h) => h.weeks.length));
    let lastRate: number | null = null;
    for (let i = 0; i < maxWeeks; i++) {
      let met = 0;
      let total = 0;
      for (const h of health) {
        const w = h.weeks[i];
        if (!w) continue;
        total += w.sets.length;
        met += w.sets.filter((s) => s.met).length;
      }
      if (total > 0) lastRate = met / total;
    }
    return lastRate;
  }, [bbProgram, bbSessions]);

  const canPowerlifting = isAdmin || premiumTrack === "powerlifting" || premiumTrack === "both";
  const canBodybuilding = isAdmin || premiumTrack === "bodybuilding" || premiumTrack === "both";

  // Each banner becomes "ready" independently, as soon as its own data
  // lands — the page never blocks on a single combined loading flag. Until
  // a banner is ready, its header (icon/title) is already showing; only the
  // body is a skeleton, so nothing about the screen's shape changes once
  // real content arrives — no full-page loading state, no layout jump.
  const psReady = !premiumLoading && psBlocks !== null && (psOpenBlock === null || psDetail !== null);
  const bbReady = !premiumLoading && bbProgramId !== undefined && (!bbProgramId || bbProgram !== null);
  // Locked only once we're sure — defaults to "not locked" (skeleton
  // instead) while premium status is still in flight, since reaching this
  // screen at all already implies premium almost all of the time.
  const psLocked = psReady && !canPowerlifting;
  const bbLocked = bbReady && !canBodybuilding;
  // The one real edge case this page can get wrong optimistically: a
  // non-premium account hitting the route directly. Only flips once we
  // actually know — never shown during the initial fetch.
  const showUpgradeTease = !premiumLoading && !isPremium && !isAdmin;

  return (
    <div
      className={`min-h-screen px-4 ${hasFloatingBar ? "pb-[184px]" : "pb-28"} max-w-lg mx-auto flex flex-col gap-5 animate-gt-page`}
      style={{ background: "var(--color-bg)", color: "var(--color-text)" }}
    >
      <Nav />
      <div className="flex items-center gap-3 pt-3">
        <BackButton variant="plain" />
        <div className="flex-1 text-2xl font-semibold" style={{ fontFamily: "var(--font-display)" }}>
          Plan Builder
        </div>
      </div>

      {showUpgradeTease ? (
        <TrackBanner icon={<MagicWand size={18} weight="duotone" />} tint="var(--neon)" title="Plan Builder" locked onOpen={() => {}}>
          <p className="text-xs leading-snug px-3.5 pb-3.5" style={{ color: "var(--color-neutral-400)" }}>
            Upgrade to premium to get a coached Powerlifting Split or Bodybuilding plan.
          </p>
        </TrackBanner>
      ) : (
        <div className="flex flex-col gap-4">
          <TrackBanner
            icon={<Lightning size={18} weight="duotone" />}
            tint="var(--neon)"
            title="Powerlifting Split"
            locked={psLocked}
            onOpen={() => navigate("/workout/power-split")}
          >
            {!psReady ? (
              <BannerSkeleton />
            ) : psLocked ? (
              <LockedBody text="Your premium account is on the Bodybuilding track." />
            ) : !psOpenBlock ? (
              <EmptyBody text="No split started yet — tap to begin one." />
            ) : (
              <div className="flex flex-col gap-2.5 px-3.5 pb-3.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold" style={{ color: "var(--color-neutral-400)" }}>
                    Block {psOpenBlock.blockNumber}
                    {psWeekInfo ? ` · Week ${psWeekInfo.pos} of ${psWeekInfo.total}` : ""}
                  </span>
                </div>
                {psWeekInfo && <SegmentBar total={psWeekInfo.total} filled={psWeekInfo.pos} dimCurrent />}
                {psCurrentDay != null && (
                  <div className="flex items-center justify-between rounded-xl px-3 py-2" style={{ background: "var(--color-neutral-850, var(--color-bg))" }}>
                    <span className="text-xs font-semibold">Day {psCurrentDay} of 4</span>
                    <span className="text-xs" style={{ color: "var(--color-neutral-500)" }}>
                      {DAY_FOCUS[psCurrentDay]}
                    </span>
                  </div>
                )}
                <span className="text-[10px] font-medium -mb-1" style={{ color: "var(--color-neutral-500)" }}>
                  Training max
                </span>
                <div className="grid grid-cols-3 gap-1.5">
                  {LIFT_FIELDS.map((l) => (
                    <div key={l.key} className="flex flex-col items-center gap-0.5 rounded-xl py-2" style={{ background: "var(--color-neutral-850, var(--color-bg))" }}>
                      <span className="text-[10px] font-medium" style={{ color: "var(--color-neutral-500)" }}>
                        {l.label}
                      </span>
                      <span className="text-[12px] font-semibold">{psOpenBlock.maxes[l.half] / 2}kg</span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </TrackBanner>

          <TrackBanner
            icon={<Barbell size={18} weight="duotone" />}
            tint="#a78bfa"
            title="Bodybuilding"
            locked={bbLocked}
            onOpen={() => navigate("/workout/bodybuilding")}
          >
            {!bbReady ? (
              <BannerSkeleton />
            ) : bbLocked ? (
              <LockedBody text="Your premium account is on the Powerlifting track." />
            ) : !bbProgram ? (
              <EmptyBody text="I haven't built your plan yet — check back after we talk." />
            ) : (
              <div className="flex flex-col gap-2.5 px-3.5 pb-3.5">
                <span className="text-xs font-semibold" style={{ color: "var(--color-neutral-400)" }}>
                  {bbProgram.name}
                  {bbBlockWeek != null ? ` · Week ${bbBlockWeek} of ${bbProgram.blockWeeks}` : ""}
                </span>
                {bbBlockWeek != null && <SegmentBar total={bbProgram.blockWeeks as number} filled={bbBlockWeek} dimCurrent />}
                {bbCurrentDay != null && (
                  <div className="flex items-center justify-between rounded-xl px-3 py-2" style={{ background: "var(--color-neutral-850, var(--color-bg))" }}>
                    <span className="text-xs font-semibold">
                      Day {bbCurrentDay.dayNumber} of {bbDays.length}
                    </span>
                    <span className="text-xs" style={{ color: "var(--color-neutral-500)" }}>
                      {bbWeeklyCompliance != null ? `${Math.round(bbWeeklyCompliance * 100)}% on target` : `${(bbCurrentDay.exerciseSlots ?? []).length} exercises`}
                    </span>
                  </div>
                )}
              </div>
            )}
          </TrackBanner>
        </div>
      )}
    </div>
  );
}

function TrackBanner({
  icon,
  tint,
  title,
  locked,
  onOpen,
  children,
}: {
  icon: React.ReactNode;
  tint: string;
  title: string;
  locked: boolean;
  onOpen: () => void;
  children: React.ReactNode;
}) {
  return (
    <div
      className="rounded-2xl overflow-hidden"
      style={{
        background: locked
          ? "var(--color-neutral-900)"
          : `linear-gradient(135deg, color-mix(in oklab, ${tint} 14%, var(--color-neutral-900)), var(--color-neutral-900))`,
        opacity: locked ? 0.75 : 1,
      }}
    >
      <button onClick={onOpen} disabled={locked} className="w-full flex items-center gap-3 p-3.5 text-left">
        <span
          className="w-9 h-9 rounded-full flex items-center justify-center shrink-0"
          style={{ background: locked ? "var(--color-neutral-800)" : `color-mix(in oklab, ${tint} 20%, transparent)`, color: locked ? "var(--color-neutral-500)" : tint }}
        >
          {locked ? <Lock size={16} /> : icon}
        </span>
        <span className="flex-1 text-sm font-semibold">{title}</span>
        {!locked && <CaretRight size={14} color="var(--color-neutral-600)" />}
      </button>
      {children}
    </div>
  );
}

// Shown in place of a banner's body while its data is still in flight — the
// card's header (icon/title) is already real, so this is the only thing
// that swaps out once content arrives, instead of the whole page blocking
// on a "Loading…" screen.
function BannerSkeleton() {
  const bar = (width: string) => (
    <div
      className="h-3 rounded-full animate-gt-shimmer"
      style={{ width, background: "linear-gradient(90deg, var(--color-neutral-850, var(--color-bg)) 25%, var(--color-neutral-800) 50%, var(--color-neutral-850, var(--color-bg)) 75%)" }}
    />
  );
  return (
    <div className="flex flex-col gap-2.5 px-3.5 pb-3.5">
      {bar("45%")}
      <div className="h-1.5 rounded-full animate-gt-shimmer" style={{ background: "linear-gradient(90deg, var(--color-neutral-850, var(--color-bg)) 25%, var(--color-neutral-800) 50%, var(--color-neutral-850, var(--color-bg)) 75%)" }} />
      <div className="h-9 rounded-xl animate-gt-shimmer" style={{ background: "linear-gradient(90deg, var(--color-neutral-850, var(--color-bg)) 25%, var(--color-neutral-800) 50%, var(--color-neutral-850, var(--color-bg)) 75%)" }} />
    </div>
  );
}

function LockedBody({ text }: { text: string }) {
  return (
    <p className="text-xs leading-snug px-3.5 pb-3.5" style={{ color: "var(--color-neutral-500)" }}>
      {text}
    </p>
  );
}

// The "nothing here yet" state — covered by premiumTrack, but no plan has
// actually been built. A gently floating barbell instead of a flat line of
// text, since this is the one place in the whole flow where "you have
// nothing" is the entire message — it earns a little life.
function EmptyBody({ text }: { text: string }) {
  return (
    <div className="flex flex-col items-center text-center gap-2 px-3.5 pb-4 pt-1">
      <span className="w-11 h-11 rounded-full flex items-center justify-center animate-gt-empty-float" style={{ background: "var(--color-neutral-850, var(--color-bg))", color: "var(--color-neutral-500)" }}>
        <Barbell size={20} weight="duotone" />
      </span>
      <span className="text-xs leading-snug" style={{ color: "var(--color-neutral-500)" }}>
        {text}
      </span>
    </div>
  );
}
