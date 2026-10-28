import { useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { Info } from "@phosphor-icons/react";
import { BackButton } from "../components/BackButton";
import { RoutineCards } from "../components/RoutineCards";
import { Nav } from "../components/Nav";
import { useActiveWorkoutBar } from "../lib/useActiveWorkoutBar";

export default function RoutinesManage() {
  const navigate = useNavigate();
  const hasFloatingBar = useActiveWorkoutBar();
  const [showInfo, setShowInfo] = useState(false);
  // Set by ProgramGenerator right after creating a plan — see RoutineCards'
  // own comment on `highlightId` for why this glows instead of navigating
  // straight into the new split.
  const highlightId = (useLocation().state as { highlightProgramId?: string } | null)?.highlightProgramId ?? null;
  return (
    <div className={`min-h-screen ${hasFloatingBar ? "pb-[184px]" : "pb-28"} max-w-lg mx-auto flex flex-col gap-4`} style={{ background: "var(--color-bg)", color: "var(--color-text)" }}>
      <Nav />
      <div className="sticky top-0 z-20 flex items-center gap-3 px-4 pt-3 pb-2" style={{ background: "var(--color-bg)" }}>
        <BackButton variant="plain" />
        <div className="relative flex items-center gap-1.5 flex-1">
          <div className="text-[28px] font-semibold" style={{ fontFamily: "var(--font-display)" }}>
            Splits
          </div>
          <button
            onClick={() => setShowInfo((v) => !v)}
            aria-label="About splits"
            className="w-5 h-5 rounded-full flex items-center justify-center"
            style={{ color: "var(--color-neutral-500)" }}
          >
            <Info size={14} />
          </button>
          {showInfo && <div onClick={() => setShowInfo(false)} className="fixed inset-0 z-40" />}
          {showInfo && (
            <div
              className="absolute top-full left-0 mt-1 z-50 px-3 py-2 rounded-xl text-xs max-w-[240px] animate-gt-pop"
              style={{ background: "var(--color-surface)", boxShadow: "var(--shadow-md)", color: "var(--color-neutral-300)" }}
            >
              Tap ⋮ to edit or delete. Open a split to start a day.
            </div>
          )}
        </div>
      </div>
      <div className="px-4">
        <button onClick={() => navigate("/routines/new")} className="btn-primary w-full h-[52px] text-[15px]">
          Create Split
        </button>
      </div>
      <RoutineCards highlightId={highlightId} />
    </div>
  );
}
