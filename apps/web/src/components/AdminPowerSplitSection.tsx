import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { CalendarCheck, CaretDown, CaretRight, CaretUp, CheckCircle, Lightning, Lock, Moon, Plus, Power, Trash } from "@phosphor-icons/react";
import { halfToKg } from "@gym-tracker/shared";
import {
  AdminPowerSplitBlockDto,
  AdminUserDetailDto,
  createPowerSplitBlock,
  deactivatePowerSplitBlock,
  deletePowerSplitBlock,
  getAdminUserPowerSplitBlock,
  getAdminUserSessions,
  getPowerSplitBlock,
  PsBlock,
  PsDayId,
  PsWeek,
  SessionDto,
  undoPowerSplit,
} from "../api";
import { DropdownMenu } from "./DropdownMenu";
import { formatDateEU } from "../lib/dateFormat";
import { Toast } from "./Toast";

// Powerlifting's half of the Premium page — kept to what Power Split's
// actual data model supports (a numbered sequence of blocks, not named
// routines), unlike Bodybuilding's full list/rename/duplicate section next
// to it. See AdminSplitsSection for that one.
export function AdminPowerSplitSection({ user }: { user: AdminUserDetailDto }) {
  const navigate = useNavigate();
  const forUserName = user.name || user.handle || user.email;
  const navState = { state: { forUserName } };

  const [block, setBlock] = useState<AdminPowerSplitBlockDto | null | undefined>(undefined);
  const [toast, setToast] = useState<{ message: string; undo?: () => void } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [weeklyOpen, setWeeklyOpen] = useState(false);
  const [fullBlock, setFullBlock] = useState<PsBlock | null>(null);
  const [sessions, setSessions] = useState<SessionDto[]>([]);

  function loadBlock() {
    getAdminUserPowerSplitBlock(user.id)
      .then(setBlock)
      .catch(() => setBlock(null));
  }

  useEffect(() => {
    loadBlock();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user.id]);

  // Read-only "which week/day is this person actually on, and how many days
  // are left this week" view, for a coach checking in without opening the
  // Hub (which only shows this for the admin's OWN account — see
  // PowerSplitHub.tsx's forUserId-aware summary). Fetched once the block is
  // known, not gated behind weeklyOpen, so the "Day X of 4" glance line can
  // show even before the full breakdown is expanded.
  useEffect(() => {
    if (!block) {
      setFullBlock(null);
      setSessions([]);
      return;
    }
    getPowerSplitBlock(block.id, user.id)
      .then(setFullBlock)
      .catch(() => setFullBlock(null));
    getAdminUserSessions(user.id)
      .then(setSessions)
      .catch(() => setSessions([]));
  }, [block?.id, user.id]);

  // Same name-matching + "first week with an undone day" scan as
  // PowerSplitHub.tsx/PowerSplitWeeks.tsx use for the lifter's own account —
  // kept local here rather than shared, since each of the three call sites
  // already duplicated it independently before this one existed.
  const weeklyProgress = useMemo(() => {
    if (!fullBlock) return null;
    const doneByWeek: Record<number, number[]> = {};
    let currentWeekNumber = fullBlock.weeks[0]?.weekNumber ?? 1;
    let currentDone: number[] = [];
    for (const w of fullBlock.weeks) {
      const done: number[] = [];
      for (const d of [1, 2, 3, 4] as PsDayId[]) {
        const name = `Day ${d} — Block ${fullBlock.blockNumber}, Week ${w.weekNumber}`;
        if (sessions.some((s) => s.status === "completed" && s.name === name)) done.push(d);
      }
      doneByWeek[w.weekNumber] = done;
      currentWeekNumber = w.weekNumber;
      currentDone = done;
      if (done.length < 4) break;
    }
    const currentWeekIdx = fullBlock.weeks.findIndex((w) => w.weekNumber === currentWeekNumber);
    const currentDay = [1, 2, 3, 4].find((d) => !currentDone.includes(d)) ?? 1;
    return {
      weeks: fullBlock.weeks,
      doneByWeek,
      currentWeekPos: currentWeekIdx + 1,
      totalWeeks: fullBlock.weeks.length,
      currentDay,
      daysLeftThisWeek: 4 - currentDone.length,
    };
  }, [fullBlock, sessions]);

  async function handleDeactivate(b: AdminPowerSplitBlockDto) {
    try {
      await deactivatePowerSplitBlock(user.id, b.id);
      loadBlock();
      setToast({
        message: `Deactivated Block ${b.blockNumber}`,
        undo: async () => {
          await undoPowerSplit(b.id, user.id);
          loadBlock();
        },
      });
    } catch (e) {
      setError((e as Error).message);
    }
  }

  async function handleDelete(b: AdminPowerSplitBlockDto) {
    if (!window.confirm(`Delete Block ${b.blockNumber}?`)) return;
    try {
      // Full detail (plates/overrides/bumps) isn't in the lightweight admin
      // status DTO — fetch it before deleting so "Undo" can recreate an
      // equivalent block. Block number and audit history won't match
      // exactly (this is a new block, not the restored same row), but the
      // lifting numbers do, which is what "I made a mistake" actually needs.
      const full = await getPowerSplitBlock(b.id, user.id);
      await deletePowerSplitBlock(b.id, user.id);
      setBlock(null);
      setToast({
        message: `Deleted Block ${b.blockNumber}`,
        undo: async () => {
          await createPowerSplitBlock(
            {
              plates: {
                unit: full.plates.unit,
                barKg: halfToKg(full.plates.barWeightHalf),
                smallestPlateKg: halfToKg(full.plates.smallestPlateHalf),
                dumbbellStepKg: halfToKg(full.plates.dumbbellStepHalf),
                cableStepKg: halfToKg(full.plates.cableStepHalf),
              },
              maxesKg: {
                bench: halfToKg(full.maxes.benchHalf),
                squat: halfToKg(full.maxes.squatHalf),
                deadlift: halfToKg(full.maxes.deadliftHalf),
                ohp: halfToKg(full.maxes.ohpHalf),
              },
              bumps: full.bumps,
              overrides: full.overrides.length > 0 ? full.overrides : undefined,
            },
            user.id
          );
          loadBlock();
        },
      });
    } catch (e) {
      setError((e as Error).message);
    }
  }

  return (
    <div className="rounded-[20px] p-4 flex flex-col gap-3" style={{ background: "var(--color-surface)" }}>
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-1.5 text-sm font-semibold">
          <Lightning size={16} weight="bold" color="var(--neon)" /> Powerlifting
        </div>
        {block === undefined ? null : !block ? (
          <DropdownMenu
            trigger={<Plus size={16} weight="bold" color="#0a0a0a" />}
            triggerClassName="w-8 h-8 rounded-full flex items-center justify-center"
            triggerStyle={{ background: "var(--neon)" }}
            items={[
              {
                label: "Set up a new split",
                icon: <Lightning size={16} />,
                onSelect: () => navigate(`/workout/power-split?forUserId=${user.id}`, navState),
              },
            ]}
          />
        ) : (
          <DropdownMenu
            items={[
              { label: "Open in Powerlifting Hub", icon: <CaretRight size={16} />, onSelect: () => navigate(`/workout/power-split?forUserId=${user.id}`, navState) },
              { label: "Deactivate", icon: <Power size={16} />, onSelect: () => handleDeactivate(block) },
              { label: "Delete", icon: <Trash size={16} />, onSelect: () => handleDelete(block), danger: true },
            ]}
          />
        )}
      </div>

      {error && (
        <p className="text-xs" style={{ color: "var(--color-danger, #ef4444)" }}>
          {error}
        </p>
      )}

      {block === undefined ? (
        <p className="text-xs py-1" style={{ color: "var(--color-neutral-500)" }}>
          Loading…
        </p>
      ) : block ? (
        <div className="flex items-center gap-3 rounded-2xl p-3" style={{ background: "var(--color-neutral-900)" }}>
          <span
            className="w-9 h-9 rounded-full flex items-center justify-center shrink-0"
            style={{ background: "color-mix(in oklab, var(--neon) 20%, transparent)", color: "var(--neon)" }}
          >
            <Lightning size={16} weight="duotone" />
          </span>
          <span className="flex-1 flex flex-col gap-0.5 min-w-0">
            <span className="text-sm font-semibold truncate">Block {block.blockNumber}</span>
            <span className="text-xs truncate" style={{ color: "var(--color-neutral-500)" }}>
              Started {formatDateEU(block.startedAt)} · Sq {block.maxes.squatHalf / 2} Bn {block.maxes.benchHalf / 2} Dl {block.maxes.deadliftHalf / 2} OH{" "}
              {block.maxes.ohpHalf / 2} kg
            </span>
          </span>
        </div>
      ) : (
        <p className="text-xs py-1" style={{ color: "var(--color-neutral-500)" }}>
          No split yet — tap + to set one up for them.
        </p>
      )}

      {block && weeklyProgress && (
        <div className="rounded-2xl overflow-hidden" style={{ background: "var(--color-neutral-900)" }}>
          <button onClick={() => setWeeklyOpen((v) => !v)} className="w-full flex items-center gap-3 p-3 text-left">
            <span
              className="w-8 h-8 rounded-full flex items-center justify-center shrink-0"
              style={{ background: "color-mix(in oklab, var(--neon) 20%, transparent)", color: "var(--neon)" }}
            >
              <CalendarCheck size={15} weight="bold" />
            </span>
            <span className="flex-1 flex flex-col gap-0.5 min-w-0">
              <span className="text-xs font-semibold">
                Week {weeklyProgress.currentWeekPos} of {weeklyProgress.totalWeeks} · Day {weeklyProgress.currentDay} of 4
              </span>
              <span className="text-[11px]" style={{ color: "var(--color-neutral-500)" }}>
                {weeklyProgress.daysLeftThisWeek === 0 ? "This week's days are done" : `${weeklyProgress.daysLeftThisWeek} day${weeklyProgress.daysLeftThisWeek === 1 ? "" : "s"} left this week`}
              </span>
            </span>
            {weeklyOpen ? <CaretUp size={14} color="var(--color-neutral-500)" /> : <CaretDown size={14} color="var(--color-neutral-500)" />}
          </button>

          {weeklyOpen && (
            <div className="flex flex-col gap-1.5 px-3 pb-3">
              {weeklyProgress.weeks.map((w) => (
                <AdminWeekRow key={w.weekNumber} week={w} done={weeklyProgress.doneByWeek[w.weekNumber]?.length ?? 0} />
              ))}
            </div>
          )}
        </div>
      )}

      {toast && (
        <Toast
          message={toast.message}
          onDone={() => setToast(null)}
          action={toast.undo ? { label: "Undo", onClick: () => void toast.undo!() } : undefined}
        />
      )}
    </div>
  );
}

// Read-only mirror of PowerSplitWeeks.tsx's WeekRow — no onClick, since a
// coach only checks in here, they don't log or edit from the admin side
// (that always happens from the lifter's own account).
function AdminWeekRow({ week, done }: { week: PsWeek; done: number }) {
  const complete = done === 4;
  const isDeload = week.type === "deload";
  const tint = isDeload ? "#5b9bf7" : "var(--neon)";
  return (
    <div className="flex items-center gap-2.5 p-2.5 rounded-xl" style={{ background: "var(--color-neutral-850, var(--color-bg))" }}>
      <span className="w-7 h-7 rounded-full flex items-center justify-center shrink-0" style={{ background: `color-mix(in oklab, ${tint} 20%, transparent)`, color: tint }}>
        {isDeload ? <Moon size={13} weight="fill" /> : <CalendarCheck size={13} weight="bold" />}
      </span>
      <span className="flex-1 flex items-center gap-1.5 text-xs font-semibold">
        {isDeload ? "Deload week" : `Week ${week.weekNumber}`}
        {week.locked && <Lock size={10} weight="bold" color="var(--color-neutral-500)" />}
      </span>
      <span className="text-[11px]" style={{ color: "var(--color-neutral-500)" }}>
        {complete ? "All 4 days done" : `${done}/4 days`}
      </span>
      {complete && <CheckCircle size={14} weight="fill" color="var(--neon)" />}
    </div>
  );
}
