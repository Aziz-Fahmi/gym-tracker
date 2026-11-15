import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { CaretRight, Lightning, Plus, Power, Trash } from "@phosphor-icons/react";
import { halfToKg } from "@gym-tracker/shared";
import {
  AdminPowerSplitBlockDto,
  AdminUserDetailDto,
  createPowerSplitBlock,
  deactivatePowerSplitBlock,
  deletePowerSplitBlock,
  getAdminUserPowerSplitBlock,
  getPowerSplitBlock,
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

  function loadBlock() {
    getAdminUserPowerSplitBlock(user.id)
      .then(setBlock)
      .catch(() => setBlock(null));
  }

  useEffect(() => {
    loadBlock();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user.id]);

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
