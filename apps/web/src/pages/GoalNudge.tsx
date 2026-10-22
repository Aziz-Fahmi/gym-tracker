import { useLocation, useNavigate } from "react-router-dom";
import { Barbell, EyeSlash } from "@phosphor-icons/react";
import { BackButton } from "../components/BackButton";
import { getWeeklyGoal, hideGoalNudgeUntilTomorrow, setGoalNudgeEnabled, startOfWeek } from "../lib/weeklyGoal";
import { listSessions } from "../api";
import { useEffect, useState } from "react";
import { useT } from "../i18n/I18nContext";

// Opened by tapping the Home weekly-goal toast. Gives the user somewhere to
// actually act on the nudge (start a workout right now) or turn it off —
// either just for the rest of today, or for good (re-enabled from Parameters
// > Notifications).
export default function GoalNudge() {
  const navigate = useNavigate();
  const { t } = useT();
  const location = useLocation();
  const stateProgress = (location.state ?? null) as { doneThisWeek: number; weeklyGoal: number; goalRemaining: number } | null;
  const [progress, setProgress] = useState(stateProgress);

  // Falls back to recomputing from scratch when this screen is opened
  // directly (e.g. a bookmark or back-navigation that dropped router state)
  // instead of assuming the toast always hands off its numbers.
  useEffect(() => {
    if (stateProgress) return;
    const weeklyGoal = getWeeklyGoal();
    const weekStart = startOfWeek(new Date());
    listSessions().then((sessions) => {
      const doneThisWeek = sessions.filter((s) => s.status === "completed" && new Date(s.date) >= weekStart).length;
      setProgress({ doneThisWeek, weeklyGoal, goalRemaining: Math.max(0, weeklyGoal - doneThisWeek) });
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div className="min-h-screen px-4 pb-10 max-w-lg mx-auto flex flex-col gap-6" style={{ background: "var(--color-bg)", color: "var(--color-text)" }}>
      <div className="flex items-center gap-3 pt-3">
        <BackButton variant="plain" />
        <div className="text-2xl font-semibold" style={{ fontFamily: "var(--font-display)" }}>
          {t("home.ringTitle")}
        </div>
      </div>

      <div className="flex flex-col items-center gap-3 py-4 text-center">
        <span className="w-16 h-16 rounded-full flex items-center justify-center" style={{ background: "var(--neon)" }}>
          <Barbell size={28} weight="fill" color="#0a0a0a" />
        </span>
        {progress ? (
          <>
            <div className="text-xl font-semibold" style={{ fontFamily: "var(--font-display)" }}>
              {progress.goalRemaining > 0
                ? `${progress.goalRemaining} ${progress.goalRemaining === 1 ? t("home.goalMoreWorkouts") : t("home.goalMoreWorkoutsPlural")} ${t("home.goalToHit")}`
                : t("home.goalHitWeekly")}
            </div>
            <div className="text-sm" style={{ color: "var(--color-neutral-400)" }}>
              {progress.doneThisWeek} {t("home.goalDoneOfWeek")} {progress.weeklyGoal} {t("home.goalDoneThisWeek")}
            </div>
          </>
        ) : (
          <div className="text-sm" style={{ color: "var(--color-neutral-500)" }}>
            {t("common.loading")}
          </div>
        )}
      </div>

      <div className="flex flex-col gap-2.5">
        <button onClick={() => navigate("/workout/start")} className="btn-primary w-full h-12 text-sm font-semibold">
          {t("home.startAWorkout")}
        </button>
        <button
          onClick={() => {
            hideGoalNudgeUntilTomorrow();
            navigate(-1);
          }}
          className="w-full h-12 rounded-full text-sm font-medium flex items-center justify-center gap-1.5"
          style={{ border: "1px solid var(--color-neutral-700)", color: "var(--color-text)" }}
        >
          <EyeSlash size={15} /> {t("home.hideUntilTomorrow")}
        </button>
        <button
          onClick={() => {
            setGoalNudgeEnabled(false);
            navigate(-1);
          }}
          className="w-full h-10 text-sm"
          style={{ color: "var(--color-neutral-500)" }}
        >
          {t("home.neverShowAgain")}
        </button>
        <p className="text-center text-xs" style={{ color: "var(--color-neutral-600)" }}>
          {t("home.turnBackOnHint")}
        </p>
      </div>
    </div>
  );
}
