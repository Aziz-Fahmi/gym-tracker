import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Barbell, CaretDown, CaretUp, CheckCircle, CopySimple, Info, PencilSimple, Star, Trash } from "@phosphor-icons/react";
import { getActivityIcon } from "../lib/activityIcons";
import { formatHoursMinutes } from "./ActivityDurationPicker";
import { createSession, deleteProgram, duplicateProgram, favoriteProgram, getProgram, getPrograms, getUser, listSessions, ProgramDetail, unfavoriteProgram } from "../api";
import { assignBodybuildingWeeks } from "../lib/bodybuildingWeeks";
import { useConfirm } from "./ConfirmDialog";
import { Collapse } from "./Collapse";
import { DropdownMenu } from "./DropdownMenu";
import { EmptyState } from "./FeedSection";
import { EntityImage } from "./EntityImage";
import { NewBadge } from "./NewBadge";
import { SwipeBlocks } from "./SwipeBlocks";
import { ListChecks } from "@phosphor-icons/react";
import { useT } from "../i18n/I18nContext";

// Starred routines always sort first (server-side), so only the top 3 — your
// most-used ones, once you've starred them — show by default; everything
// else sits behind "Show all" instead of a long scroll of every routine
// you've ever made.
const COLLAPSED_COUNT = 3;

// Shared between /workout/start (adds "Start Empty Workout" above) and
// /workout/routines (adds "New Routine" above instead) — both screens in the
// design handoff render byte-identical routine cards (Gym Tracker App.dc.html
// ~L208-226 vs ~L235-253).
export function RoutineCards({ highlightId = null }: { highlightId?: string | null } = {}) {
  const navigate = useNavigate();
  const { t } = useT();
  const { confirm, dialog } = useConfirm();
  const [programs, setPrograms] = useState<Awaited<ReturnType<typeof getPrograms>>>([]);
  const [selectedProgramId, setSelectedProgramId] = useState<string | null>(null);
  const [programDetail, setProgramDetail] = useState<ProgramDetail | null>(null);
  // Days with at least one completed session for this program — the only
  // completion signal this card shows, so a coached split assigned here (e.g.
  // a Bodybuilding program, which is just a Program row like any other) at
  // least reads as "in progress" instead of looking identical whether it's
  // untouched or fully done every time it's opened.
  const [doneDayIds, setDoneDayIds] = useState<Set<string>>(new Set());
  const [sessionsLoaded, setSessionsLoaded] = useState(false);
  // Set once a prior week-cycle was fully completed and the program's just
  // reused its single template for a fresh week — a coach seeing every day
  // suddenly unchecked right after their client finished a week otherwise
  // looks identical to a plan nobody's touched yet. Only meaningful for a
  // single-week-template program (a cycling coached split), not a real
  // multi-week periodized routine.
  const [lastCompletedWeekNumber, setLastCompletedWeekNumber] = useState<number | null>(null);
  const [selectedDayId, setSelectedDayId] = useState<string | null>(null);
  // The account's active coached Bodybuilding split (if any) — auto-opened
  // below with its next not-done day already selected, same treatment
  // StartWorkout's dedicated Powerlifting Split card gives its own block.
  // Without this, a coached split assigned here (it's just a Program like
  // any other) sat collapsed and required manually picking a day every time,
  // unlike the Power Split card right above it on the same screen.
  const [autoOpenProgramId, setAutoOpenProgramId] = useState<string | null>(null);
  const autoOpenedRef = useRef(false);
  const autoSelectedDayRef = useRef(false);
  // Which week's days are shown — a block can span 8-16 weeks, so dumping
  // every week's day grid inline (the old behavior) made the card scroll
  // forever before you ever reached a "Start workout" button. One week at a
  // time, picked from a horizontal pill row, instead.
  const [selectedWeekNumber, setSelectedWeekNumber] = useState<number | null>(null);
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Starts expanded when arriving with a routine to highlight — that routine
  // could land anywhere in the list (it isn't necessarily starred), so the
  // normal top-4-collapsed view could otherwise hide the very thing the user
  // was just sent here to look at.
  const [showAll, setShowAll] = useState(!!highlightId);
  const [infoOpenId, setInfoOpenId] = useState<string | null>(null);
  const highlightRef = useRef<HTMLDivElement | null>(null);
  // Per-card refs (only one program is ever open at a time, but several
  // cards are rendered) so "Show sessions" can scroll the specific card that
  // was tapped into view, same treatment as every other expandable section
  // in the app. The day-exercise preview only ever shows inside whichever
  // one card is currently open, so one shared ref covers it.
  const cardRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const previewRef = useRef<HTMLDivElement | null>(null);
  // Takes a getter, not the element itself — the preview div only mounts
  // once a day with slots is actually selected, so reading `.current`
  // eagerly (at the same time setSelectedDayId is called, before React has
  // re-rendered) read null on the very first tap every time; it only
  // "worked" on a second tap because by then the div from the first tap was
  // already sitting in the DOM. Reading it lazily inside the timeout, after
  // the state update has had a chance to render, fixes that.
  function scrollSoon(getEl: () => HTMLDivElement | null) {
    setTimeout(() => getEl()?.scrollIntoView({ behavior: "smooth", block: "center" }), 80);
  }
  function toggleProgram(id: string, isOpen: boolean) {
    setSelectedProgramId(isOpen ? null : id);
    if (!isOpen) scrollSoon(() => cardRefs.current[id]);
  }
  function toggleDay(dayId: string, on: boolean) {
    setSelectedDayId(on ? null : dayId);
    if (!on) scrollSoon(() => previewRef.current);
  }

  useEffect(() => {
    refresh();
    getUser()
      .then((u) => setAutoOpenProgramId(u.bodybuildingProgramId ?? null))
      .catch(() => {});
  }, []);

  // Auto-opens the active coached split once the program list has loaded and
  // actually contains it — including un-collapsing the list if it isn't
  // among the first few shown.
  useEffect(() => {
    if (autoOpenedRef.current || !autoOpenProgramId || programs.length === 0) return;
    const index = programs.findIndex((p) => p.id === autoOpenProgramId);
    if (index === -1) return;
    autoOpenedRef.current = true;
    if (index >= COLLAPSED_COUNT) setShowAll(true);
    setSelectedProgramId(autoOpenProgramId);
  }, [autoOpenProgramId, programs]);

  // Scrolls the just-generated routine into view so the glow (below) is
  // actually visible without the user having to go hunting for it in a long
  // list — a plain pulse animation on a card that's off-screen goes unnoticed.
  useEffect(() => {
    if (highlightId && highlightRef.current) {
      highlightRef.current.scrollIntoView({ behavior: "smooth", block: "center" });
    }
  }, [highlightId, programs]);

  function refresh() {
    getPrograms().then(setPrograms).catch((e) => setError(e.message));
  }

  async function handleToggleFavorite(programId: string, isFavorite: boolean) {
    setPrograms((prev) => {
      const next = prev.map((p) => (p.id === programId ? { ...p, isFavorite: !isFavorite } : p));
      // Mirror the server's stable favorites-first sort locally so the card
      // doesn't wait on a round trip to jump to/from the top.
      next.sort((a, b) => Number(b.isFavorite) - Number(a.isFavorite));
      return next;
    });
    try {
      if (isFavorite) await unfavoriteProgram(programId);
      else await favoriteProgram(programId);
    } catch (e) {
      setError((e as Error).message);
      refresh();
    }
  }

  useEffect(() => {
    setSelectedDayId(null);
    setSelectedWeekNumber(null);
    setDoneDayIds(new Set());
    setLastCompletedWeekNumber(null);
    setSessionsLoaded(false);
    if (!selectedProgramId) {
      setProgramDetail(null);
      return;
    }
    Promise.all([getProgram(selectedProgramId), listSessions({ programId: selectedProgramId })])
      .then(([program, sessions]) => {
        setProgramDetail(program);
        if (program.weeks.length === 1) {
          // Single-week-template (cycling) program — the same day ids get
          // reused every week, so "ever completed" would stay checked off
          // forever even after a week closes and a fresh one starts. Scope
          // "done" to just the CURRENT week's bucket, same as
          // BodybuildingWeek/Hub, so finishing a week actually unmarks the
          // days again instead of looking permanently done.
          const dayIds = program.weeks[0].days.map((d) => d.id);
          const assignment = assignBodybuildingWeeks(sessions, program.id, dayIds);
          setDoneDayIds(new Set(assignment[assignment.length - 1].sessionByDay.keys()));
          if (assignment.length > 1) setLastCompletedWeekNumber(assignment.length - 1);
        } else {
          // A real multi-week periodized routine has distinct day ids per
          // week already, so "ever completed this exact day id" is correct.
          const done = new Set(sessions.filter((s) => s.status === "completed" && s.programDayId).map((s) => s.programDayId as string));
          setDoneDayIds(done);
        }
        setSessionsLoaded(true);
      })
      .catch((e) => {
        setError(e.message);
        setSessionsLoaded(true);
      });
  }, [selectedProgramId]);

  // Pre-selects the first not-yet-done day of the auto-opened split, once
  // both its detail and its completed-day set have actually loaded — mirrors
  // StartWorkout's autoSelectedSplitRef for the Powerlifting Split card.
  useEffect(() => {
    if (autoSelectedDayRef.current || !autoOpenProgramId) return;
    if (programDetail?.id !== autoOpenProgramId || !sessionsLoaded) return;
    autoSelectedDayRef.current = true;
    const week = programDetail.weeks[0];
    const nextDay = week ? week.days.find((d) => !doneDayIds.has(d.id)) ?? week.days[0] ?? null : null;
    if (nextDay) setSelectedDayId(nextDay.id);
  }, [autoOpenProgramId, programDetail, sessionsLoaded, doneDayIds]);

  async function handleDuplicateProgram(programId: string) {
    try {
      await duplicateProgram(programId);
      refresh();
    } catch (e) {
      setError((e as Error).message);
    }
  }

  async function handleDeleteProgram(programId: string, name: string) {
    const ok = await confirm(t("workout.confirmDeleteRoutine").replace("{name}", name));
    if (!ok) return;
    try {
      await deleteProgram(programId);
      if (selectedProgramId === programId) setSelectedProgramId(null);
      refresh();
    } catch (e) {
      setError((e as Error).message);
    }
  }

  async function startProgramDay(programId: string, programDayId: string) {
    setStarting(true);
    try {
      const session = await createSession({ programId, programDayId });
      navigate(`/session/${session.id}`);
    } catch (e) {
      setError((e as Error).message);
      setStarting(false);
    }
  }

  return (
    <>
      {error && (
        <p className="text-sm px-4" style={{ color: "var(--danger)" }}>
          {error}
        </p>
      )}
      {(showAll ? programs : programs.slice(0, COLLAPSED_COUNT)).map((p) => {
        const isOpen = selectedProgramId === p.id;
        const isHighlighted = p.id === highlightId;
        return (
          <div
            key={p.id}
            ref={(el) => {
              cardRefs.current[p.id] = el;
              if (isHighlighted) highlightRef.current = el;
            }}
            className={`mx-4 rounded-[20px] overflow-hidden ${isHighlighted ? "animate-gt-pulse-glow" : ""}`}
            style={{ background: "var(--color-surface)" }}
          >
            <div className="flex items-start gap-2.5 pt-2.5 pb-3 pl-4 pr-2">
              <span
                className="shrink-0 w-9 h-9 rounded-full flex items-center justify-center mt-0.5"
                style={{ background: "var(--color-neutral-900)", color: "var(--color-accent)" }}
              >
                <ListChecks size={17} weight="bold" />
              </span>
              <div className="flex-1 min-w-0 flex flex-col gap-0.5">
                <div className="flex items-center justify-between gap-1.5">
                  <div onClick={() => toggleProgram(p.id, isOpen)} className="flex-1 min-w-0 flex flex-col gap-0.5 text-left cursor-pointer">
                    <span className="flex items-center gap-1.5 text-[16px] font-semibold">
                      <span className="min-w-0 truncate">{p.name}</span>
                      <span className="relative inline-flex shrink-0">
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            setInfoOpenId((v) => (v === p.id ? null : p.id));
                          }}
                          aria-label="About this split"
                          className="w-5 h-5 rounded-full flex items-center justify-center"
                          style={{ color: "var(--color-neutral-500)" }}
                        >
                          <Info size={13} />
                        </button>
                        {infoOpenId === p.id && <div onClick={() => setInfoOpenId(null)} className="fixed inset-0 z-40" />}
                        {infoOpenId === p.id && (
                          <div
                            className="absolute top-full left-0 mt-1 z-50 px-3 py-2 rounded-xl text-xs max-w-[220px] animate-gt-pop"
                            style={{ background: "var(--color-surface)", boxShadow: "var(--shadow-md)", color: "var(--color-neutral-300)" }}
                          >
                            {p.type === "531" ? t("workout.periodized531") : t("workout.customRoutine")}
                          </div>
                        )}
                      </span>
                      <NewBadge createdAt={p.createdAt} />
                      {p.type === "531" && (
                        <span
                          className="text-[10px] font-semibold px-1.5 py-0.5 rounded-full shrink-0"
                          style={{ border: "1px solid var(--color-neutral-700)", color: "var(--color-neutral-300)" }}
                        >
                          {t("workout.program")}
                        </span>
                      )}
                    </span>
                  </div>
                  <div className="flex items-center gap-0.5 shrink-0">
                    <button
                      onClick={() => handleToggleFavorite(p.id, p.isFavorite)}
                      aria-label={p.isFavorite ? "Unstar split" : "Star split"}
                      className="w-7 h-7 flex items-center justify-center"
                    >
                      <Star size={16} weight={p.isFavorite ? "fill" : "regular"} color={p.isFavorite ? "#facc15" : "var(--color-neutral-600)"} />
                    </button>
                    <DropdownMenu
                      items={[
                        ...(p.type === "custom" ? [{ label: t("common.edit"), icon: <PencilSimple size={16} />, onSelect: () => navigate(`/routines/${p.id}/edit`) }] : []),
                        { label: t("workout.duplicate"), icon: <CopySimple size={16} />, onSelect: () => handleDuplicateProgram(p.id) },
                        { label: t("common.delete"), icon: <Trash size={16} />, onSelect: () => handleDeleteProgram(p.id, p.name), danger: true },
                      ]}
                    />
                  </div>
                </div>
                {p.description && (
                  <button onClick={() => toggleProgram(p.id, isOpen)} className="text-left">
                    <span className="text-xs" style={{ color: "var(--color-neutral-500)" }}>{p.description}</span>
                  </button>
                )}
              </div>
            </div>
            <div className="px-3.5 pb-3">
              <button
                onClick={() => toggleProgram(p.id, isOpen)}
                className="w-full h-9 rounded-full text-xs font-semibold flex items-center justify-center gap-1.5"
                style={{ background: "var(--color-neutral-900)", color: "var(--color-neutral-300)" }}
              >
                {isOpen ? <CaretUp size={13} weight="bold" /> : <CaretDown size={13} weight="bold" />}
                {isOpen ? "Hide sessions" : "Show sessions"}
              </button>
            </div>
            <Collapse open={isOpen}>
              {programDetail?.id === p.id && (
              <div className="px-3.5 pb-3.5 flex flex-col gap-3">
                {lastCompletedWeekNumber != null && (
                  <div className="flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold" style={{ background: "color-mix(in oklab, var(--neon) 14%, transparent)", color: "var(--neon)" }}>
                    <CheckCircle size={14} weight="fill" />
                    Week {lastCompletedWeekNumber} complete — now on a fresh week
                  </div>
                )}
                {programDetail.weeks.length > 1 && (
                  <div className="flex gap-1.5 overflow-x-auto -mx-0.5 px-0.5" style={{ scrollbarWidth: "none" }}>
                    {programDetail.weeks.map((week) => {
                      const on = (selectedWeekNumber ?? programDetail.weeks[0].weekNumber) === week.weekNumber;
                      return (
                        <button
                          key={week.id}
                          onClick={() => {
                            setSelectedWeekNumber(week.weekNumber);
                            setSelectedDayId(null);
                          }}
                          className="shrink-0 h-8 px-3 rounded-full text-xs font-semibold"
                          style={{ background: on ? "var(--neon)" : "var(--color-neutral-900)", color: on ? "#0a0a0a" : "var(--color-neutral-300)" }}
                        >
                          {t("workout.week")} {week.weekNumber}
                          {week.isDeload ? ` · ${t("workout.deload")}` : ""}
                        </button>
                      );
                    })}
                  </div>
                )}
                {(() => {
                  const activeWeek =
                    programDetail.weeks.find((w) => w.weekNumber === (selectedWeekNumber ?? programDetail.weeks[0]?.weekNumber)) ?? programDetail.weeks[0];
                  if (!activeWeek) return null;
                  return (
                    <div className="grid grid-cols-2 gap-1.5">
                      {activeWeek.days.map((day) => {
                        const on = selectedDayId === day.id;
                        const done = doneDayIds.has(day.id);
                        return (
                          <button
                            key={day.id}
                            onClick={() => toggleDay(day.id, on)}
                            className="h-[54px] rounded-[14px] px-3 flex items-center gap-2 text-left"
                            style={{ background: on ? "var(--neon)" : "var(--color-neutral-900)", color: on ? "#0a0a0a" : "var(--color-text)" }}
                          >
                            <span
                              className="shrink-0 w-7 h-7 rounded-full flex items-center justify-center"
                              style={{ background: on ? "rgba(10,10,10,.14)" : done ? "color-mix(in oklab, var(--neon) 20%, transparent)" : "var(--color-neutral-800)" }}
                            >
                              {done ? (
                                <CheckCircle size={15} weight="fill" color={on ? "#0a0a0a" : "var(--neon)"} />
                              ) : (
                                <Barbell size={15} weight="bold" color={on ? "#0a0a0a" : "var(--color-accent)"} />
                              )}
                            </span>
                            <span className="text-sm font-semibold whitespace-nowrap overflow-hidden text-ellipsis">
                              {day.label ?? `${t("workout.day")} ${day.dayNumber}`}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  );
                })()}
                <Collapse open={!!selectedDayId}>
                  {(() => {
                    const day = programDetail.weeks.flatMap((w) => w.days).find((d) => d.id === selectedDayId);
                    const slots = day?.exerciseSlots ?? [];
                    const activities = day?.activities ?? [];
                    // One combined, swipeable preview list — exercises first,
                    // then activities (e.g. a cycling finisher) — instead of
                    // activities being silently left out of the day preview
                    // even though they're part of the planned day.
                    type PreviewItem = { kind: "exercise"; slot: (typeof slots)[number] } | { kind: "activity"; dayActivity: (typeof activities)[number] };
                    const items: PreviewItem[] = [
                      ...slots.map((slot) => ({ kind: "exercise" as const, slot })),
                      ...activities.map((dayActivity) => ({ kind: "activity" as const, dayActivity })),
                    ];
                    if (items.length === 0) return null;
                    return (
                      <div className="rounded-2xl p-2" style={{ background: "var(--color-neutral-900)" }} ref={previewRef}>
                        {/* Swiped in blocks of 3, same mechanic as Progress's
                            Recent PRs list (SwipeBlocks) — previewing a day
                            with 6-8 exercises used to dump the whole list on
                            screen at once instead of a quick glance. */}
                        <SwipeBlocks
                          items={items}
                          blockSize={3}
                          renderItem={(item) =>
                            item.kind === "exercise" ? (
                              <div key={item.slot.id} className="flex items-center gap-2.5 px-2 py-1.5">
                                <span className="w-8 h-8 rounded-lg overflow-hidden shrink-0" style={{ background: "var(--color-neutral-800)" }}>
                                  {item.slot.exercise && (
                                    <EntityImage
                                      name={item.slot.exercise.name}
                                      imageUrl={item.slot.exercise.imageUrl}
                                      thumbPath={item.slot.exercise.thumbPath}
                                      demoImageUrl={item.slot.exercise.demoImageUrl}
                                    />
                                  )}
                                </span>
                                <span className="flex-1 min-w-0 text-sm truncate">{item.slot.exercise?.name ?? "Exercise"}</span>
                                <span className="text-xs shrink-0" style={{ color: "var(--color-neutral-500)" }}>
                                  {item.slot.sets.length} x {item.slot.sets[0]?.targetReps ?? "-"}
                                </span>
                              </div>
                            ) : (
                              (() => {
                                const ActivityIcon = getActivityIcon(item.dayActivity.activity);
                                return (
                                  <div key={item.dayActivity.id} className="flex items-center gap-2.5 px-2 py-1.5">
                                    <span className="w-8 h-8 rounded-lg overflow-hidden shrink-0 flex items-center justify-center" style={{ background: "var(--color-accent-900)" }}>
                                      <ActivityIcon size={16} color="var(--color-accent)" />
                                    </span>
                                    <span className="flex-1 min-w-0 text-sm truncate">{item.dayActivity.activity.name}</span>
                                    <span className="text-xs shrink-0" style={{ color: "var(--color-neutral-500)" }}>
                                      {item.dayActivity.targetDurationSec ? formatHoursMinutes(Math.round(item.dayActivity.targetDurationSec / 60)) : "-"}
                                    </span>
                                  </div>
                                );
                              })()
                            )
                          }
                        />
                      </div>
                    );
                  })()}
                </Collapse>
                <button
                  onClick={() => selectedDayId && startProgramDay(p.id, selectedDayId)}
                  disabled={!selectedDayId || starting}
                  className="btn-primary h-[50px] w-full text-[15px]"
                >
                  {starting
                    ? t("builder.starting")
                    : (() => {
                        const selectedDay = programDetail.weeks.flatMap((w) => w.days).find((d) => d.id === selectedDayId);
                        return selectedDay ? `Start ${selectedDay.label ?? `Day ${selectedDay.dayNumber}`} Workout` : t("workout.startWorkout");
                      })()}
                </button>
              </div>
              )}
            </Collapse>
          </div>
        );
      })}
      {programs.length > COLLAPSED_COUNT && (
        <button
          onClick={() => setShowAll((v) => !v)}
          className="mx-4 h-10 rounded-full text-sm font-semibold flex items-center justify-center gap-1.5"
          style={{ border: "1px solid var(--color-neutral-800)", color: "var(--color-neutral-300)" }}
        >
          {showAll ? "Show less" : `Show all (${programs.length})`}
          <CaretDown size={12} style={{ transform: showAll ? "rotate(180deg)" : undefined }} />
        </button>
      )}
      {programs.length === 0 && (
        <div className="px-4">
          <EmptyState
            icon={ListChecks}
            title={t("workout.noRoutinesYet")}
            message={t("workout.noRoutinesYetDesc")}
            action={{ label: t("workout.createRoutine"), onClick: () => navigate("/routines/new") }}
          />
        </div>
      )}
      {dialog}
    </>
  );
}
