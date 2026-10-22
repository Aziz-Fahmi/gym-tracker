import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { saveReturnScroll } from "../lib/returnScroll";
import { CaretDown, CaretRight, ClipboardText } from "@phosphor-icons/react";
import {
  EXPLORE_EQUIPMENT_OPTIONS,
  EXPLORE_GOAL_OPTIONS,
  EXPLORE_LEVEL_OPTIONS,
  EXPLORE_PROGRAMS,
  ExploreEquipment,
  ExploreFilterOption,
  ExploreGoal,
  ExploreLevel,
} from "../data/explorePrograms";
import { useT } from "../i18n/I18nContext";

const LEVEL_KEY: Record<ExploreLevel, "explore.levelBeginner" | "explore.levelIntermediate" | "explore.levelPro"> = {
  beginner: "explore.levelBeginner",
  intermediate: "explore.levelIntermediate",
  pro: "explore.levelPro",
};
const EQUIPMENT_KEY: Record<ExploreEquipment, "explore.equipGym" | "explore.equipBodyweight" | "explore.equipDumbbells"> = {
  gym: "explore.equipGym",
  bodyweight: "explore.equipBodyweight",
  dumbbells: "explore.equipDumbbells",
};
const GOAL_KEY: Record<ExploreGoal, "explore.goalMuscle" | "explore.goalPower" | "explore.goalLoseWeight"> = {
  muscle: "explore.goalMuscle",
  power: "explore.goalPower",
  lose_weight: "explore.goalLoseWeight",
};

function FilterRow<T extends string>({
  label,
  options,
  labelFor,
  value,
  onChange,
}: {
  label: string;
  options: ExploreFilterOption<T>[];
  labelFor: (value: T) => string;
  value: T | null;
  onChange: (v: T | null) => void;
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <span className="text-[11px] tracking-[0.08em] uppercase px-4" style={{ color: "var(--color-neutral-500)" }}>
        {label}
      </span>
      <div className="flex gap-2 px-4 overflow-x-auto pb-0.5 gt-no-scrollbar">
        {options.map((opt) => {
          const selected = value === opt.value;
          const Icon = opt.Icon;
          return (
            <button
              key={opt.value}
              onClick={() => onChange(selected ? null : opt.value)}
              className="shrink-0 h-9 px-3.5 rounded-full text-[13px] font-medium flex items-center gap-1.5 whitespace-nowrap"
              style={{
                border: `1px solid ${selected ? "var(--color-accent)" : "var(--color-divider)"}`,
                background: selected ? "color-mix(in oklab, var(--neon) 16%, transparent)" : "var(--color-surface)",
                color: selected ? "var(--color-accent)" : "var(--color-text)",
              }}
            >
              <Icon size={14} weight={selected ? "fill" : "regular"} />
              {labelFor(opt.value)}
            </button>
          );
        })}
      </div>
    </div>
  );
}

// Curated-programs browser — three single-select filters (level, equipment,
// goal) narrow a static catalog of program shells down to a matching list.
// Routine content for each program is intentionally empty for now (see
// ExploreProgramDetail); this is the discovery/filter layer the user asked
// for, sitting right below "From a routine" on the Start Workout page.
const COLLAPSED_COUNT = 3;

// Persisted so that tapping into a program's detail page and hitting back
// doesn't reset these — StartWorkout fully unmounts/remounts this component
// on that round trip (a real route change), so plain useState would
// otherwise always reset to "no filters" + collapsed.
const FILTERS_KEY = "gt-explore-filters";

interface ExploreFiltersState {
  level: ExploreLevel | null;
  equipment: ExploreEquipment | null;
  goal: ExploreGoal | null;
  showAll: boolean;
}

function loadExploreFilters(): ExploreFiltersState {
  try {
    const raw = sessionStorage.getItem(FILTERS_KEY);
    if (raw) return JSON.parse(raw) as ExploreFiltersState;
  } catch {
    // ignore — just start from defaults
  }
  return { level: null, equipment: null, goal: null, showAll: false };
}

export function ExploreSection() {
  const navigate = useNavigate();
  const { t } = useT();
  const restored = loadExploreFilters();
  const [level, setLevel] = useState<ExploreLevel | null>(restored.level);
  const [equipment, setEquipment] = useState<ExploreEquipment | null>(restored.equipment);
  const [goal, setGoal] = useState<ExploreGoal | null>(restored.goal);
  const [showAll, setShowAll] = useState(restored.showAll);

  useEffect(() => {
    try {
      sessionStorage.setItem(FILTERS_KEY, JSON.stringify({ level, equipment, goal, showAll }));
    } catch {
      // ignore — worst case the filters just don't survive a remount
    }
  }, [level, equipment, goal, showAll]);

  const allResults = EXPLORE_PROGRAMS.filter(
    (p) => (!level || p.level === level) && (!equipment || p.equipment === equipment) && (!goal || p.goal === goal)
  );
  const results = showAll ? allResults : allResults.slice(0, COLLAPSED_COUNT);
  const hiddenCount = allResults.length - results.length;

  return (
    <div className="flex flex-col gap-3 pt-1">
      <FilterRow
        label={t("explore.level")}
        options={EXPLORE_LEVEL_OPTIONS}
        labelFor={(v) => t(LEVEL_KEY[v])}
        value={level}
        onChange={(v) => {
          setLevel(v);
          setShowAll(false);
        }}
      />
      <FilterRow
        label={t("explore.equipment")}
        options={EXPLORE_EQUIPMENT_OPTIONS}
        labelFor={(v) => t(EQUIPMENT_KEY[v])}
        value={equipment}
        onChange={(v) => {
          setEquipment(v);
          setShowAll(false);
        }}
      />
      <FilterRow
        label={t("explore.goal")}
        options={EXPLORE_GOAL_OPTIONS}
        labelFor={(v) => t(GOAL_KEY[v])}
        value={goal}
        onChange={(v) => {
          setGoal(v);
          setShowAll(false);
        }}
      />

      <div className="flex flex-col gap-2 px-4 pt-1">
        {results.map((program) => {
          const LevelIcon = EXPLORE_LEVEL_OPTIONS.find((o) => o.value === program.level)!.Icon;
          const EquipmentIcon = EXPLORE_EQUIPMENT_OPTIONS.find((o) => o.value === program.equipment)!.Icon;
          const GoalIcon = EXPLORE_GOAL_OPTIONS.find((o) => o.value === program.goal)!.Icon;
          return (
            <button
              key={program.id}
              onClick={() => {
                saveReturnScroll();
                navigate(`/workout/explore/${program.id}`);
              }}
              className="flex items-center gap-3 p-3.5 rounded-[18px] text-left"
              style={{ background: "var(--color-surface)" }}
            >
              <div className="flex-1 min-w-0 flex flex-col gap-1.5">
                <span className="text-[15px] font-semibold leading-tight">
                  {t(LEVEL_KEY[program.level])} {t(EQUIPMENT_KEY[program.equipment])} · {t(GOAL_KEY[program.goal])}
                </span>
                <div className="flex items-center gap-3 flex-wrap">
                  <span className="flex items-center gap-1 text-[11px]" style={{ color: "var(--color-neutral-400)" }}>
                    <LevelIcon size={12} color="var(--color-accent)" /> {t(LEVEL_KEY[program.level])}
                  </span>
                  <span className="flex items-center gap-1 text-[11px]" style={{ color: "var(--color-neutral-400)" }}>
                    <EquipmentIcon size={12} color="var(--color-accent)" /> {t(EQUIPMENT_KEY[program.equipment])}
                  </span>
                  <span className="flex items-center gap-1 text-[11px]" style={{ color: "var(--color-neutral-400)" }}>
                    <GoalIcon size={12} color="var(--color-accent)" /> {t(GOAL_KEY[program.goal])}
                  </span>
                </div>
                <span className="flex items-center gap-1 text-[11px]" style={{ color: "var(--color-neutral-500)" }}>
                  <ClipboardText size={12} /> {program.routineCount} {t("explore.routines")}
                </span>
              </div>
              <CaretRight size={16} color="var(--color-neutral-600)" className="shrink-0" />
            </button>
          );
        })}
        {results.length === 0 && (
          <p className="text-sm text-center py-6" style={{ color: "var(--color-neutral-500)" }}>
            {t("explore.noMatch")}
          </p>
        )}
        {hiddenCount > 0 && (
          <button
            onClick={() => setShowAll(true)}
            className="w-full flex items-center justify-center gap-1.5 text-sm font-semibold py-2.5"
            style={{ color: "var(--color-accent)" }}
          >
            {t("explore.showMore")} ({hiddenCount})
            <CaretDown size={13} />
          </button>
        )}
        {showAll && allResults.length > COLLAPSED_COUNT && (
          <button
            onClick={() => setShowAll(false)}
            className="w-full flex items-center justify-center gap-1.5 text-sm font-semibold py-2.5"
            style={{ color: "var(--color-neutral-400)" }}
          >
            {t("explore.showLess")}
            <CaretDown size={13} style={{ transform: "rotate(180deg)" }} />
          </button>
        )}
      </div>
    </div>
  );
}
