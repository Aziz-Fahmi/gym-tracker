import { useEffect, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { ArrowLeft, MagnifyingGlass, PersonSimpleRun, Star } from "@phosphor-icons/react";
import { ActivityDto, getActivities } from "../api";
import { EmptyState } from "../components/FeedSection";
import { ClearButton } from "../components/ClearButton";
import { getActivityIcon } from "../lib/activityIcons";
import { useActiveWorkoutBar } from "../lib/useActiveWorkoutBar";

// A real route (not the old inline search dropdown) for picking a freeform
// activity to log inside an in-progress workout — same returnTo/navigate-back
// pattern as ExercisePickerPage, just single-select since adding an activity
// to a session is immediate (no multi-add batch here).
export default function AddActivityPickerPage() {
  const navigate = useNavigate();
  const location = useLocation();
  // Opened via "Replace activity" from inside an in-progress workout, which
  // keeps its own floating bottom bar mounted the whole time — without
  // reserving space for it here too, that bar sits on top of (and blocks
  // taps on) the last couple rows of this list.
  const hasFloatingBar = useActiveWorkoutBar();
  const state = location.state as { returnTo?: string; excludeIds?: string[]; meta?: Record<string, unknown> } | null;
  const returnTo = state?.returnTo ?? "/workout/activities";
  const excludeIds = state?.excludeIds ?? [];

  const [activities, setActivities] = useState<ActivityDto[]>([]);
  const [query, setQuery] = useState("");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    getActivities()
      .then(setActivities)
      .catch((e) => setError(e.message));
  }, []);

  const q = query.trim().toLowerCase();
  // Already logged, pending, or planned-for-today in the workout this picker
  // was opened from — showing them again invites a duplicate log for the
  // same activity, so they're left out entirely rather than just disabled.
  const selectable = excludeIds.length ? activities.filter((a) => !excludeIds.includes(a.id)) : activities;
  const filtered = q ? selectable.filter((a) => a.name.toLowerCase().includes(q)) : selectable;

  function handlePick(a: ActivityDto) {
    navigate(returnTo, { replace: true, state: { pickedActivity: a, meta: state?.meta } });
  }

  return (
    <div className="min-h-screen max-w-lg mx-auto flex flex-col animate-gt-page" style={{ background: "var(--color-bg)", color: "var(--color-text)" }}>
      {/* Sticky, same treatment as ExercisePickerPage — the search box
          follows you while scrolling a long activities list. */}
      <div className="sticky top-0 z-20 flex flex-col gap-3 p-4 pb-3" style={{ background: "var(--color-bg)" }}>
        <div className="flex items-center gap-3">
          <button onClick={() => navigate(-1)} aria-label="Cancel" className="w-11 h-11 rounded-full flex items-center justify-center shrink-0" style={{ background: "var(--color-surface)" }}>
            <ArrowLeft size={18} />
          </button>
          <div className="text-[22px] font-semibold" style={{ fontFamily: "var(--font-display)" }}>
            Add activity
          </div>
        </div>

        <div className="relative">
          <MagnifyingGlass size={15} style={{ position: "absolute", left: 14, top: 13, color: "var(--color-neutral-500)" }} />
          <input
            autoFocus
            placeholder="Search activities"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            className="w-full h-10 pl-9 pr-8 rounded-xl text-sm outline-none"
            style={{ background: "var(--color-neutral-900)", color: "var(--color-text)" }}
          />
          {query && <ClearButton onClear={() => setQuery("")} style={{ right: 10 }} />}
        </div>
      </div>

      <div className={`flex-1 px-4 flex flex-col gap-3 ${hasFloatingBar ? "pb-[184px]" : "pb-4"}`}>
        {error && (
          <p className="text-xs" style={{ color: "var(--danger)" }}>
            {error}
          </p>
        )}

        {filtered.length > 0 ? (
          <div className="flex flex-col gap-1.5 animate-gt-rise">
            {filtered.map((a) => {
              const Icon = getActivityIcon(a);
              return (
                <button
                  key={a.id}
                  onClick={() => handlePick(a)}
                  className="flex items-center gap-3 text-left px-3.5 h-14 rounded-2xl text-[16px] font-medium shrink-0 active:scale-[0.98] transition-transform duration-150"
                  style={{ background: "var(--color-surface)" }}
                >
                  <span className="w-9 h-9 rounded-full flex items-center justify-center shrink-0" style={{ background: "var(--color-neutral-900)" }}>
                    <Icon size={18} color="var(--color-accent)" />
                  </span>
                  <span className="flex-1 min-w-0 truncate">{a.name}</span>
                  {a.isFavorite && <Star size={14} weight="fill" color="#facc15" />}
                </button>
              );
            })}
          </div>
        ) : (
          <EmptyState icon={PersonSimpleRun} title="No activities found" message={q ? "Try a different search." : "No activities yet."} />
        )}
      </div>
    </div>
  );
}
