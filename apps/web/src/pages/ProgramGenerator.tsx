import { useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  Barbell,
  CaretLeft,
  CaretRight,
  ChartBar,
  Flame,
  HandFist,
  Leaf,
  Lightning,
  MagicWand,
  PencilSimple,
  PersonSimple,
  Target,
  Trophy,
} from "@phosphor-icons/react";
import { updateUser } from "../api";
import { BackButton } from "../components/BackButton";
import { PremiumBadge } from "../components/PremiumBadge";
import { ExperienceLevel, usePremiumStatus } from "../lib/premium";
import { generateProgram, GenerateEquipment, GenerateFocus, GenerateGoal, GenerateSessionLength } from "../lib/generateProgram";

const EXPERIENCE_OPTIONS: Array<{ value: ExperienceLevel; label: string; sub: string; icon: typeof Leaf }> = [
  { value: "beginner", label: "Beginner", sub: "New to training", icon: Leaf },
  { value: "intermediate", label: "Intermediate", sub: "Been at it a while", icon: Flame },
  { value: "advanced", label: "Advanced", sub: "Know exactly what I want", icon: Trophy },
];

const GOAL_OPTIONS: Array<{ value: GenerateGoal; label: string; icon: typeof ChartBar }> = [
  { value: "muscle", label: "Build muscle", icon: ChartBar },
  { value: "power", label: "Get stronger", icon: Lightning },
  { value: "lose_weight", label: "Lose weight", icon: Target },
];

const EQUIPMENT_OPTIONS: Array<{ value: GenerateEquipment; label: string; icon: typeof Barbell }> = [
  { value: "gym", label: "Full gym", icon: Barbell },
  { value: "dumbbells", label: "Dumbbells", icon: HandFist },
  { value: "bodyweight", label: "Bodyweight", icon: PersonSimple },
];

const LENGTH_OPTIONS: Array<{ value: GenerateSessionLength; label: string; sub: string }> = [
  { value: "short", label: "Short", sub: "4 exercises" },
  { value: "medium", label: "Medium", sub: "6 exercises" },
  { value: "long", label: "Long", sub: "8 exercises" },
];

const FOCUS_OPTIONS: Array<{ value: GenerateFocus; label: string; sub: string }> = [
  { value: "balanced", label: "Balanced", sub: "Even across every muscle" },
  { value: "upper", label: "Upper body", sub: "More chest, back, arms, shoulders" },
  { value: "lower", label: "Lower body", sub: "More quads, hamstrings, glutes" },
  { value: "push", label: "Push-dominant", sub: "More chest, shoulders, triceps" },
  { value: "pull", label: "Pull-dominant", sub: "More back, biceps, traps" },
];

const DEFAULTS = {
  goal: "muscle" as GenerateGoal,
  equipment: "gym" as GenerateEquipment,
  daysPerWeek: 3,
  musclesPerDay: 4,
  sessionLength: "medium" as GenerateSessionLength,
  focus: "balanced" as GenerateFocus,
};

type StepKey = "experience" | "equipment" | "goal" | "days" | "muscles" | "focus" | "length";

interface WizardStep {
  key: StepKey;
  question: string;
  sub: string;
}

const EXPERIENCE_STEP: WizardStep = { key: "experience", question: "How experienced are you?", sub: "This decides how many questions come next." };

const TIER_STEPS: WizardStep[] = [
  { key: "equipment", question: "What equipment do you have?", sub: "This decides which exercises make the cut." },
  { key: "goal", question: "What's the goal?", sub: "This sets the rep ranges for every exercise." },
  { key: "days", question: "How many days a week can you train?", sub: "The plan is built around this many sessions." },
  { key: "muscles", question: "How many muscle groups per session?", sub: "Fewer means a focused split, more means closer to full-body." },
  { key: "focus", question: "Anything you want to prioritize?", sub: "Tilts which muscles show up more often across the week." },
  { key: "length", question: "How long should each session be?", sub: "This sets how many exercises land in each session." },
];

// Beginner tier only answers equipment after the experience question (that's
// a real constraint), everything else gets a fixed, sensible default
// (3-day full body, balanced focus) instead of decisions a brand-new user
// has no basis to make yet. Intermediate/advanced answer the full checklist.
function stepsFor(experience: ExperienceLevel): WizardStep[] {
  return experience === "beginner" ? [EXPERIENCE_STEP, TIER_STEPS[0]] : [EXPERIENCE_STEP, ...TIER_STEPS];
}

function Pill({ selected, onClick, children }: { selected: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      onClick={onClick}
      className="flex-1 flex flex-col items-center gap-1.5 py-3.5 rounded-2xl text-sm font-medium transition-colors"
      style={{
        border: `1.5px solid ${selected ? "var(--neon)" : "var(--color-neutral-800)"}`,
        background: selected ? "color-mix(in oklab, var(--neon) 16%, var(--color-neutral-900))" : "var(--color-neutral-900)",
        color: selected ? "var(--color-accent)" : "var(--color-text)",
      }}
    >
      {children}
    </button>
  );
}

// Premium-only, reached from WorkoutHub's "Smart Plan" card (itself hidden
// for non-premium accounts, see usePremiumStatus there). Fetches the
// account's current experience level only to pre-select the first question,
// not to skip it: the wizard always asks, since the account-level setting in
// Parameters is easy to never visit, and tapping Smart Plan should never
// silently assume beginner or advanced on someone's behalf.
export default function ProgramGenerator() {
  const { isPremium, experienceLevel, loading: loadingUser } = usePremiumStatus();

  if (loadingUser) return null;

  if (!isPremium) {
    return (
      <div className="min-h-screen px-4 pb-10 max-w-lg mx-auto flex flex-col gap-4 animate-gt-page" style={{ background: "var(--color-bg)", color: "var(--color-text)" }}>
        <div className="flex items-center gap-3 pt-3">
          <BackButton variant="plain" />
        </div>
        <p className="text-sm" style={{ color: "var(--color-neutral-400)" }}>
          Smart Plan is a premium feature.
        </p>
      </div>
    );
  }

  return <ProgramGeneratorWizard initialExperience={experienceLevel} />;
}

// Split out so `initialExperience` only ever gets set once, from whatever
// the account actually had saved at the moment this page opened, instead of
// a useState initializer racing the account fetch above and permanently
// capturing the hook's "beginner" default before it resolved.
function ProgramGeneratorWizard({ initialExperience }: { initialExperience: ExperienceLevel }) {
  const navigate = useNavigate();

  const [stepIndex, setStepIndex] = useState(0);
  // True while the user is fixing a single answer from the review screen —
  // the next advance (tapping an option, or "Next") should drop them back on
  // review instead of marching them through every remaining question again.
  const [editing, setEditing] = useState(false);
  const [experience, setExperience] = useState<ExperienceLevel>(initialExperience);
  const [goal, setGoal] = useState<GenerateGoal>(DEFAULTS.goal);
  const [daysPerWeek, setDaysPerWeek] = useState(DEFAULTS.daysPerWeek);
  const [musclesPerDay, setMusclesPerDay] = useState(DEFAULTS.musclesPerDay);
  const [equipment, setEquipment] = useState<GenerateEquipment>(DEFAULTS.equipment);
  const [sessionLength, setSessionLength] = useState<GenerateSessionLength>(DEFAULTS.sessionLength);
  const [focus, setFocus] = useState<GenerateFocus>(DEFAULTS.focus);
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const isBeginner = experience === "beginner";
  const steps = stepsFor(experience);
  const onReview = stepIndex >= steps.length;
  const current = steps[stepIndex];

  function goNext() {
    if (editing) {
      setEditing(false);
      setStepIndex(steps.length);
      return;
    }
    setStepIndex((i) => i + 1);
  }
  function goBack() {
    setStepIndex((i) => Math.max(0, i - 1));
  }
  function jumpTo(key: StepKey) {
    const i = steps.findIndex((s) => s.key === key);
    if (i >= 0) {
      setEditing(true);
      setStepIndex(i);
    }
  }

  async function handleGenerate() {
    setGenerating(true);
    setError(null);
    try {
      const program = await generateProgram({
        goal: isBeginner ? DEFAULTS.goal : goal,
        daysPerWeek: isBeginner ? DEFAULTS.daysPerWeek : daysPerWeek,
        musclesPerDay: isBeginner ? 6 : musclesPerDay,
        equipment,
        sessionLength: isBeginner ? DEFAULTS.sessionLength : sessionLength,
        focus: isBeginner ? DEFAULTS.focus : focus,
        beginnerNotes: isBeginner,
      });
      // Keep Parameters' own experience-level setting in sync with whatever
      // was actually picked here, so the next visit to this wizard (or any
      // other feature that reads it) reflects the live answer, not a stale
      // one from whenever they last opened Settings.
      if (experience !== initialExperience) {
        updateUser({ experienceLevel: experience }).catch(() => {});
      }
      // Land on the routines list with this one glowing instead of dropping
      // straight into edit mode: the user asked to actually notice the new
      // plan and choose to tap it, not be force-navigated into it.
      navigate("/workout/routines", { state: { highlightProgramId: program.id } });
    } catch (e) {
      setError((e as Error).message);
      setGenerating(false);
    }
  }

  return (
    <div className="min-h-screen px-4 pb-10 max-w-lg mx-auto flex flex-col gap-5 animate-gt-page" style={{ background: "var(--color-bg)", color: "var(--color-text)" }}>
      <div className="flex items-center gap-3 pt-3">
        {stepIndex === 0 ? (
          <BackButton variant="plain" />
        ) : (
          <button
            onClick={goBack}
            className="w-9 h-9 rounded-full flex items-center justify-center transition-transform active:scale-90"
            style={{ background: "var(--color-surface)" }}
          >
            <CaretLeft size={16} weight="bold" />
          </button>
        )}
        <div className="flex-1 flex items-center gap-2 text-2xl font-semibold" style={{ fontFamily: "var(--font-display)" }}>
          Smart Plan <PremiumBadge compact />
        </div>
      </div>

      <div className="flex gap-1.5">
        {steps.map((_, i) => (
          <span key={i} className="flex-1 h-1 rounded-full transition-colors duration-300" style={{ background: i <= stepIndex ? "var(--neon)" : "var(--color-neutral-800)" }} />
        ))}
        <span className="flex-1 h-1 rounded-full transition-colors duration-300" style={{ background: onReview ? "var(--neon)" : "var(--color-neutral-800)" }} />
      </div>

      {error && (
        <p className="text-sm" style={{ color: "var(--danger)" }}>
          {error}
        </p>
      )}

      {!onReview && (
        <div key={current.key} className="flex flex-col gap-4 animate-gt-slide-l">
          <div className="flex flex-col gap-1">
            <span className="text-xl font-semibold">{current.question}</span>
            <span className="text-sm" style={{ color: "var(--color-neutral-400)" }}>
              {current.sub}
            </span>
          </div>

          {current.key === "experience" && (
            <div className="flex gap-2">
              {EXPERIENCE_OPTIONS.map((opt) => (
                <Pill key={opt.value} selected={experience === opt.value} onClick={() => { setExperience(opt.value); goNext(); }}>
                  <opt.icon size={20} weight={experience === opt.value ? "fill" : "regular"} />
                  {opt.label}
                  <span className="text-[11px] font-normal" style={{ color: "var(--color-neutral-500)" }}>
                    {opt.sub}
                  </span>
                </Pill>
              ))}
            </div>
          )}

          {current.key === "equipment" && (
            <div className="flex gap-2">
              {EQUIPMENT_OPTIONS.map((opt) => (
                <Pill key={opt.value} selected={equipment === opt.value} onClick={() => { setEquipment(opt.value); goNext(); }}>
                  <opt.icon size={20} weight={equipment === opt.value ? "fill" : "regular"} />
                  {opt.label}
                </Pill>
              ))}
            </div>
          )}

          {current.key === "goal" && (
            <div className="flex gap-2">
              {GOAL_OPTIONS.map((opt) => (
                <Pill key={opt.value} selected={goal === opt.value} onClick={() => { setGoal(opt.value); goNext(); }}>
                  <opt.icon size={20} weight={goal === opt.value ? "fill" : "regular"} />
                  {opt.label}
                </Pill>
              ))}
            </div>
          )}

          {current.key === "days" && (
            <div className="flex gap-2">
              {[2, 3, 4, 5, 6].map((n) => (
                <Pill key={n} selected={daysPerWeek === n} onClick={() => { setDaysPerWeek(n); goNext(); }}>
                  {n}
                </Pill>
              ))}
            </div>
          )}

          {current.key === "muscles" && (
            <div className="flex gap-2">
              {[2, 3, 4, 5, 6].map((n) => (
                <Pill key={n} selected={musclesPerDay === n} onClick={() => { setMusclesPerDay(n); goNext(); }}>
                  {n}
                </Pill>
              ))}
            </div>
          )}

          {current.key === "focus" && (
            <div className="flex flex-col gap-2">
              {FOCUS_OPTIONS.map((opt) => (
                <button
                  key={opt.value}
                  onClick={() => { setFocus(opt.value); goNext(); }}
                  className="flex flex-col gap-0.5 px-4 py-3 rounded-2xl text-left transition-colors"
                  style={{
                    border: `1.5px solid ${focus === opt.value ? "var(--neon)" : "var(--color-neutral-800)"}`,
                    background: focus === opt.value ? "color-mix(in oklab, var(--neon) 16%, var(--color-neutral-900))" : "var(--color-neutral-900)",
                  }}
                >
                  <span className="text-sm font-semibold" style={{ color: focus === opt.value ? "var(--color-accent)" : "var(--color-text)" }}>
                    {opt.label}
                  </span>
                  <span className="text-xs" style={{ color: "var(--color-neutral-500)" }}>
                    {opt.sub}
                  </span>
                </button>
              ))}
            </div>
          )}

          {current.key === "length" && (
            <div className="flex gap-2">
              {LENGTH_OPTIONS.map((opt) => (
                <Pill key={opt.value} selected={sessionLength === opt.value} onClick={() => { setSessionLength(opt.value); goNext(); }}>
                  {opt.label}
                  <span className="text-[11px] font-normal" style={{ color: "var(--color-neutral-500)" }}>
                    {opt.sub}
                  </span>
                </Pill>
              ))}
            </div>
          )}

          {current.key !== "experience" && (
            <button onClick={goNext} className="text-sm font-semibold self-center mt-1" style={{ color: "var(--color-neutral-500)" }}>
              Not sure, use the recommended option
            </button>
          )}

          <div className="flex gap-2 mt-1">
            <button
              onClick={goBack}
              disabled={stepIndex === 0}
              className="flex-1 h-11 rounded-full text-sm font-semibold flex items-center justify-center gap-1.5 transition-colors disabled:opacity-40"
              style={{ border: "1px solid var(--color-neutral-800)", color: "var(--color-text)" }}
            >
              <CaretLeft size={14} weight="bold" /> Previous
            </button>
            <button
              onClick={goNext}
              className="flex-1 h-11 rounded-full text-sm font-semibold flex items-center justify-center gap-1.5 transition-colors"
              style={{ background: "var(--neon)", color: "#0a0a0a" }}
            >
              Next <CaretRight size={14} weight="bold" />
            </button>
          </div>
        </div>
      )}

      {onReview && (
        <div className="flex flex-col gap-4 animate-gt-slide-l">
          <div className="flex flex-col gap-1">
            <span className="text-xl font-semibold">Ready to build your plan</span>
            <span className="text-sm" style={{ color: "var(--color-neutral-400)" }}>
              {isBeginner
                ? "A 3-day full-body plan with a short cue on every exercise, matched to the equipment you picked."
                : "Tap any answer below to change it, then generate. You can still edit any exercise afterward."}
            </span>
          </div>

          <div className="flex flex-col rounded-2xl p-1 overflow-hidden" style={{ background: "var(--color-surface)" }}>
            <SummaryRow label="Experience" value={EXPERIENCE_OPTIONS.find((o) => o.value === experience)?.label ?? experience} onEdit={() => jumpTo("experience")} />
            <SummaryRow label="Equipment" value={EQUIPMENT_OPTIONS.find((o) => o.value === equipment)?.label ?? equipment} onEdit={() => jumpTo("equipment")} />
            {!isBeginner && (
              <>
                <SummaryRow label="Goal" value={GOAL_OPTIONS.find((o) => o.value === goal)?.label ?? goal} onEdit={() => jumpTo("goal")} />
                <SummaryRow label="Days per week" value={String(daysPerWeek)} onEdit={() => jumpTo("days")} />
                <SummaryRow label="Muscles per session" value={String(musclesPerDay)} onEdit={() => jumpTo("muscles")} />
                <SummaryRow label="Focus" value={FOCUS_OPTIONS.find((o) => o.value === focus)?.label ?? focus} onEdit={() => jumpTo("focus")} />
                <SummaryRow label="Session length" value={LENGTH_OPTIONS.find((o) => o.value === sessionLength)?.label ?? sessionLength} onEdit={() => jumpTo("length")} last />
              </>
            )}
          </div>

          <button onClick={handleGenerate} disabled={generating} className="btn-primary w-full h-12 text-[15px] mt-1 flex items-center justify-center gap-2">
            <MagicWand size={18} weight="bold" />
            {generating ? "Building your plan..." : "Generate my plan"}
          </button>
        </div>
      )}
    </div>
  );
}

function SummaryRow({ label, value, onEdit, last = false }: { label: string; value: string; onEdit: () => void; last?: boolean }) {
  return (
    <button
      onClick={onEdit}
      className="flex items-center justify-between gap-3 px-3 py-2.5 text-left transition-colors"
      style={{ borderBottom: last ? "none" : "1px solid var(--color-neutral-800)" }}
    >
      <span className="text-sm" style={{ color: "var(--color-neutral-400)" }}>
        {label}
      </span>
      <span className="flex items-center gap-1.5 text-sm font-semibold">
        {value}
        <PencilSimple size={12} style={{ color: "var(--color-neutral-500)" }} />
      </span>
    </button>
  );
}
