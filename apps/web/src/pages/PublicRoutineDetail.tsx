import { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { Barbell, Check, Copy } from "@phosphor-icons/react";
import { duplicateProgram, getProgram, ProgramDetail } from "../api";
import { BackButton } from "../components/BackButton";
import { EntityImage } from "../components/EntityImage";
import { useActiveWorkoutBar } from "../lib/useActiveWorkoutBar";

// Read-only "what's actually in this routine" view, opened by tapping a
// routine in someone's public profile (PublicProfile.tsx) — previously
// tapping did nothing, only the inline "Copy" button worked, so there was no
// way to actually look at a routine before deciding to copy it. GET
// /api/programs/:id is now visibility-aware (same rule as sessions), so this
// reuses the real program-detail fetch instead of needing a separate route.
export default function PublicRoutineDetail() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const hasFloatingBar = useActiveWorkoutBar();
  const [program, setProgram] = useState<ProgramDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copying, setCopying] = useState(false);
  const [copied, setCopied] = useState(false);
  const [premiumBlocked, setPremiumBlocked] = useState(false);

  useEffect(() => {
    if (!id) return;
    getProgram(id)
      .then(setProgram)
      .catch((e) => setError((e as Error).message));
  }, [id]);

  async function handleCopy() {
    if (!id) return;
    setCopying(true);
    try {
      await duplicateProgram(id);
      setCopied(true);
    } catch (e) {
      const message = (e as Error).message;
      if (message.includes("premium")) {
        setPremiumBlocked(true);
      } else {
        setError(message);
      }
    } finally {
      setCopying(false);
    }
  }

  return (
    <div className={`min-h-screen ${hasFloatingBar ? "pb-[184px]" : "pb-28"} max-w-lg mx-auto flex flex-col gap-5`} style={{ background: "var(--color-bg)", color: "var(--color-text)" }}>
      <div className="flex items-center gap-3 px-4 pt-3">
        <BackButton variant="plain" />
        <div className="text-[20px] font-semibold" style={{ fontFamily: "var(--font-display)" }}>
          Routine
        </div>
      </div>

      {error && (
        <p className="px-4 text-sm" style={{ color: "var(--danger)" }}>
          {error}
        </p>
      )}

      {!program ? (
        <div className="mx-4 rounded-[20px] h-32 animate-pulse" style={{ background: "var(--color-surface)" }} />
      ) : (
        <>
          <div className="px-4 flex flex-col gap-3">
            <span className="text-2xl font-semibold leading-tight" style={{ fontFamily: "var(--font-display)" }}>
              {program.name}
            </span>
            {program.description && (
              <p className="text-sm leading-relaxed" style={{ color: "var(--color-neutral-400)" }}>
                {program.description}
              </p>
            )}
            {premiumBlocked ? (
              <div className="w-full h-[52px] rounded-full text-[15px] font-semibold flex items-center justify-center gap-2" style={{ background: "var(--color-neutral-800)", color: "var(--color-neutral-400)" }}>
                Premium member's split — can't be copied
              </div>
            ) : (
              <button
                onClick={handleCopy}
                disabled={copying || copied}
                className="w-full h-[52px] rounded-full text-[15px] font-semibold flex items-center justify-center gap-2"
                style={{ background: copied ? "var(--color-neutral-800)" : "var(--neon)", color: copied ? "var(--color-neutral-400)" : "#0a0a0a" }}
              >
                {copied ? <Check size={18} weight="bold" /> : <Copy size={18} weight="bold" />}
                {copied ? "Copied to my splits" : copying ? "Copying…" : "Copy to my splits"}
              </button>
            )}
          </div>

          <div className="h-px" style={{ background: "var(--color-neutral-800)" }} />

          <div className="px-4 flex flex-col gap-4">
            {program.weeks.map((week) => (
              <div key={week.id} className="flex flex-col gap-3">
                {program.weeks.length > 1 && (
                  <span className="text-sm font-semibold" style={{ color: "var(--color-neutral-500)" }}>
                    {week.label || `Week ${week.weekNumber}`}
                  </span>
                )}
                {week.days.map((day) => (
                  <div key={day.id} className="rounded-[18px] overflow-hidden" style={{ background: "var(--color-surface)" }}>
                    <div className="px-4 py-3" style={{ borderBottom: "1px solid var(--color-neutral-800)" }}>
                      <span className="text-[15px] font-semibold">{day.label || `Day ${day.dayNumber}`}</span>
                    </div>
                    {(day.exerciseSlots ?? []).map((slot, i) => (
                      <button
                        key={slot.id}
                        onClick={() => slot.exercise && navigate(`/exercise/${slot.exercise.id}`)}
                        disabled={!slot.exercise}
                        className="w-full flex items-center gap-3 px-4 py-3 text-left"
                        style={{ borderTop: i > 0 ? "1px solid var(--color-neutral-800)" : undefined }}
                      >
                        <div className="w-11 h-11 shrink-0">
                          {slot.exercise ? (
                            <EntityImage name={slot.exercise.name} imageUrl={slot.exercise.imageUrl} thumbPath={slot.exercise.thumbPath} demoImageUrl={slot.exercise.demoImageUrl} />
                          ) : (
                            <div className="w-full h-full rounded-full flex items-center justify-center" style={{ background: "var(--color-neutral-900)" }}>
                              <Barbell size={16} color="var(--color-neutral-600)" />
                            </div>
                          )}
                        </div>
                        <div className="flex-1 min-w-0 flex flex-col gap-0.5">
                          <span className="text-[14px] leading-tight">{slot.exercise?.name ?? "Unknown exercise"}</span>
                        </div>
                        <span
                          className="shrink-0 text-xs font-semibold px-2.5 py-1 rounded-full"
                          style={{ background: "var(--color-neutral-900)", color: "var(--color-accent)" }}
                        >
                          {slot.sets.length} × {slot.sets[0]?.targetReps ?? "-"}
                        </span>
                      </button>
                    ))}
                    {(day.activities ?? []).map((a) => (
                      <div key={a.id} className="flex items-center gap-3 px-4 py-3" style={{ borderTop: "1px solid var(--color-neutral-800)" }}>
                        <span className="text-[14px] flex-1">{a.activity.name}</span>
                        {a.targetDurationSec != null && (
                          <span className="text-xs" style={{ color: "var(--color-neutral-500)" }}>
                            {Math.round(a.targetDurationSec / 60)} min
                          </span>
                        )}
                      </div>
                    ))}
                  </div>
                ))}
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
