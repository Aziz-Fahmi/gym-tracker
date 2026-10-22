import { useEffect, useState } from "react";
import { getUser, updateUser, UserDto } from "../api";
import { BackButton } from "../components/BackButton";
import { clearGoalNudgeHiddenUntil, getGoalNudgeHiddenUntil, isGoalNudgeEnabled, setGoalNudgeEnabled } from "../lib/weeklyGoal";
import { useT } from "../i18n/I18nContext";

const LANGUAGES = [
  { value: "en", label: "English" },
  { value: "fr", label: "Français" },
  { value: "es", label: "Español" },
];

const EXPERIENCE_LEVELS = [
  { value: "beginner", label: "Beginner" },
  { value: "intermediate", label: "Intermediate" },
  { value: "advanced", label: "Advanced" },
];

export default function ParametersSettings() {
  const { t } = useT();
  const [user, setUser] = useState<UserDto | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [goalNudgeEnabled, setGoalNudgeEnabledState] = useState(() => isGoalNudgeEnabled());
  const [hiddenUntil, setHiddenUntil] = useState(() => getGoalNudgeHiddenUntil());

  function toggleGoalNudge() {
    const next = !goalNudgeEnabled;
    setGoalNudgeEnabled(next);
    setGoalNudgeEnabledState(next);
    setHiddenUntil(getGoalNudgeHiddenUntil());
  }

  function showGoalNudgeNow() {
    clearGoalNudgeHiddenUntil();
    setHiddenUntil(null);
  }

  useEffect(() => {
    getUser()
      .then(setUser)
      .catch((e) => setError(e.message));
  }, []);

  async function updateField<K extends "unit" | "distanceUnit" | "lengthUnit" | "language" | "experienceLevel">(key: K, value: string) {
    if (!user) return;
    setUser({ ...user, [key]: value });
    setSaved(false);
    try {
      const updated = await updateUser({ [key]: value } as Parameters<typeof updateUser>[0]);
      setUser(updated);
      setSaved(true);
    } catch (e) {
      setError((e as Error).message);
    }
  }

  return (
    <div className="min-h-screen px-4 pb-10 max-w-lg mx-auto flex flex-col gap-4" style={{ background: "var(--color-bg)", color: "var(--color-text)" }}>
      <div className="flex items-center gap-3 pt-3">
        <BackButton variant="plain" />
        <div className="text-2xl font-semibold" style={{ fontFamily: "var(--font-display)" }}>
          {t("parameters.title")}
        </div>
      </div>
      <p className="text-sm" style={{ color: "var(--color-neutral-400)" }}>
        {t("parameters.description")}
      </p>

      {error && (
        <p className="text-sm" style={{ color: "var(--danger)" }}>
          {error}
        </p>
      )}
      {!user && (
        <p className="text-sm" style={{ color: "var(--color-neutral-500)" }}>
          {t("common.loading")}
        </p>
      )}

      {user && (
        <div className="rounded-[20px] overflow-hidden" style={{ background: "var(--color-surface)" }}>
          <ParamRow
            label={t("parameters.weightUnit")}
            value={user.unit}
            options={[
              { value: "kg", label: "Kilograms (kg)" },
              { value: "lbs", label: "Pounds (lbs)" },
            ]}
            onChange={(v) => updateField("unit", v)}
            sep={false}
          />
          <ParamRow
            label={t("parameters.distanceUnit")}
            value={user.distanceUnit}
            options={[
              { value: "km", label: "Kilometers (km)" },
              { value: "miles", label: "Miles" },
            ]}
            onChange={(v) => updateField("distanceUnit", v)}
          />
          <ParamRow
            label={t("parameters.lengthUnit")}
            value={user.lengthUnit}
            options={[
              { value: "cm", label: "Centimeters (cm)" },
              { value: "inches", label: "Inches" },
            ]}
            onChange={(v) => updateField("lengthUnit", v)}
          />
          <ParamRow
            label={t("parameters.language")}
            value={user.language}
            options={LANGUAGES}
            onChange={(v) => updateField("language", v)}
            disabled
            disabledHint="Coming soon"
          />
          <ParamRow
            label="Experience level"
            value={user.experienceLevel}
            options={EXPERIENCE_LEVELS}
            onChange={(v) => updateField("experienceLevel", v)}
            saved={saved}
            savedLabel={t("common.saved")}
          />
        </div>
      )}

      {saved && (
        <div className="flex items-center gap-3 px-4 py-3 rounded-[20px]" style={{ background: "var(--color-surface)" }}>
          <span className="flex-1 text-[13px]" style={{ color: "var(--color-neutral-400)" }}>
            {t("parameters.refreshNeeded")}
          </span>
          <button
            onClick={() => window.location.reload()}
            className="text-[13px] font-semibold px-3 py-1.5 rounded-full"
            style={{ background: "var(--neon)", color: "#0a0a0a" }}
          >
            {t("common.refresh")}
          </button>
        </div>
      )}

      <div className="flex flex-col gap-1.5">
        <span className="text-[11px] tracking-[0.08em] uppercase" style={{ color: "var(--color-neutral-500)" }}>
          {t("parameters.notifications")}
        </span>
        <div className="rounded-[20px] overflow-hidden" style={{ background: "var(--color-surface)" }}>
          <div className="flex items-center gap-3 px-4 py-3">
            <div className="flex-1 flex flex-col gap-0.5">
              <span className="text-[15px]">{t("parameters.weeklyGoalReminder")}</span>
              <span className="text-[12px]" style={{ color: "var(--color-neutral-500)" }}>
                {t("parameters.weeklyGoalReminderDesc")}
              </span>
            </div>
            <button
              onClick={toggleGoalNudge}
              aria-label="Toggle weekly goal reminder"
              className="relative w-[46px] h-[26px] rounded-full shrink-0 transition-colors"
              style={{ background: goalNudgeEnabled ? "var(--neon)" : "var(--color-neutral-700)" }}
            >
              <span
                className="absolute top-[3px] w-5 h-5 rounded-full bg-white transition-all"
                style={{ left: goalNudgeEnabled ? 23 : 3 }}
              />
            </button>
          </div>
          {goalNudgeEnabled && hiddenUntil && (
            <div className="flex items-center gap-3 px-4 py-3" style={{ borderTop: "1px solid var(--color-neutral-800)" }}>
              <span className="flex-1 text-[13px]" style={{ color: "var(--color-neutral-400)" }}>
                {t("parameters.snoozedUntilTomorrow")}
              </span>
              <button onClick={showGoalNudgeNow} className="text-[13px] font-semibold" style={{ color: "var(--color-accent)" }}>
                {t("parameters.showNow")}
              </button>
            </div>
          )}
        </div>
      </div>

    </div>
  );
}

function ParamRow({
  label,
  value,
  options,
  onChange,
  sep = true,
  saved,
  savedLabel,
  disabled,
  disabledHint,
}: {
  label: string;
  value: string;
  options: Array<{ value: string; label: string }>;
  onChange: (value: string) => void;
  sep?: boolean;
  saved?: boolean;
  savedLabel?: string;
  disabled?: boolean;
  disabledHint?: string;
}) {
  return (
    <div className="flex items-center gap-3 px-4 py-3" style={{ borderTop: sep ? "1px solid var(--color-neutral-800)" : undefined }}>
      <div className="flex-1 flex flex-col gap-0.5">
        <span className="text-[15px]">{label}</span>
        {disabled && disabledHint ? (
          <span className="text-[11px]" style={{ color: "var(--color-neutral-500)" }}>
            {disabledHint}
          </span>
        ) : (
          saved && (
            <span className="text-[11px]" style={{ color: "var(--color-accent)" }}>
              {savedLabel ?? "Saved"}
            </span>
          )
        )}
      </div>
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        disabled={disabled}
        className="h-[38px] px-2.5 rounded-xl text-sm outline-none disabled:opacity-50"
        style={{ border: "1px solid var(--color-neutral-800)", background: "var(--color-neutral-900)", color: "var(--color-text)" }}
      >
        {options.map((opt) => (
          <option key={opt.value} value={opt.value}>
            {opt.label}
          </option>
        ))}
      </select>
    </div>
  );
}
