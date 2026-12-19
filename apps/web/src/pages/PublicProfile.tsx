import { useEffect, useRef, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { CaretLeft, Lock, MagnifyingGlass, Prohibit, UserCirclePlus, UserCircleMinus, Clock, Copy, Check } from "@phosphor-icons/react";
import type { Program } from "@gym-tracker/shared";
import {
  blockUser,
  duplicateProgram,
  followUser,
  getPublicProfile,
  getPublicUserPrograms,
  getPublicUserSessions,
  PublicProfile as PublicProfileDto,
  SessionMediaItem,
  unfollowUser,
} from "../api";
import { UserCard, UserCardSkeleton } from "../components/UserCard";
import { useConfirm } from "../components/ConfirmDialog";
import { DropdownMenu } from "../components/DropdownMenu";
import { FeedSession, WorkoutFeedRow } from "../components/FeedSection";
import { MediaViewer } from "../components/MediaViewer";
import { useUserUnits } from "../lib/units";
import { saveReturnScroll, consumeReturnScroll } from "../lib/returnScroll";
import { BackButton } from "../components/BackButton";
import { useT } from "../i18n/I18nContext";

// Starred/top-3 routines preview — same collapse-then-"show more" shape as
// RoutineCards' own favorites list, so a profile with many splits doesn't
// dump its entire history on screen at once.
const COLLAPSED_ROUTINE_COUNT = 3;

// Read-only counterpart to Profile.tsx for someone else's account —
// /u/:handle. Shows the same UserCard (non-editable) plus a plain session
// list when visible; a locked placeholder with a follow button otherwise.
export default function PublicProfile() {
  const { handle } = useParams<{ handle: string }>();
  const navigate = useNavigate();
  const { t } = useT();
  const { confirm, dialog } = useConfirm();
  const { weightUnit } = useUserUnits();
  const [data, setData] = useState<PublicProfileDto | null>(null);
  const [sessions, setSessions] = useState<FeedSession[]>([]);
  const [programs, setPrograms] = useState<Program[]>([]);
  const [showAllRoutines, setShowAllRoutines] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [copyingId, setCopyingId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [lightbox, setLightbox] = useState<{ items: SessionMediaItem[]; index: number } | null>(null);
  const scrollRestoredRef = useRef(false);

  useEffect(() => {
    if (!handle) return;
    getPublicProfile(handle)
      .then((d) => {
        setData(d);
        if (d.isSelf) navigate("/profile", { replace: true });
      })
      .catch((e) => setError(e.message));
  }, [handle, navigate]);

  useEffect(() => {
    if (!handle || !data?.profile) return;
    getPublicUserSessions(handle)
      .then(setSessions)
      .catch(() => {});
    getPublicUserPrograms(handle)
      .then(setPrograms)
      .catch(() => {});
  }, [handle, data?.profile]);

  // Restores scroll position after returning from one of this user's
  // sessions/routines opened below — a real route change, so this page
  // unmounts.
  useEffect(() => {
    if (scrollRestoredRef.current || !data?.profile) return;
    scrollRestoredRef.current = true;
    const y = consumeReturnScroll();
    if (y) requestAnimationFrame(() => window.scrollTo(0, y));
  }, [data?.profile]);

  async function handleCopyProgram(program: Program) {
    setCopyingId(program.id);
    try {
      await duplicateProgram(program.id);
      setCopiedId(program.id);
      setTimeout(() => setCopiedId((cur) => (cur === program.id ? null : cur)), 1500);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setCopyingId(null);
    }
  }

  async function handleFollow() {
    if (!handle) return;
    setBusy(true);
    try {
      const res = await followUser(handle);
      setData((d) => (d ? { ...d, followStatus: res.status } : d));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function handleUnfollow() {
    if (!handle) return;
    setBusy(true);
    try {
      await unfollowUser(handle);
      setData((d) => (d ? { ...d, followStatus: "none" } : d));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function handleBlock() {
    if (!handle) return;
    const ok = await confirm(t("friends.confirmBlock"), t("friends.block"));
    if (!ok) return;
    setBusy(true);
    try {
      await blockUser(handle);
      // Blocking hides this profile from the viewer too — nothing left to
      // show here, so bounce back rather than leaving a stale page up.
      navigate(-1);
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }

  if (error) {
    return (
      <div className="min-h-[100dvh] flex flex-col items-center justify-center gap-2 px-6 text-center" style={{ background: "var(--color-bg)", color: "var(--color-text)" }}>
        <BackButton variant="plain" />
        <div className="text-base font-semibold">User not found</div>
        <div className="text-sm" style={{ color: "var(--color-neutral-500)" }}>{error}</div>
      </div>
    );
  }

  if (!data) {
    return (
      <div className="min-h-[100dvh] pt-4" style={{ background: "var(--color-bg)" }}>
        <UserCardSkeleton />
      </div>
    );
  }

  return (
    <div className="min-h-[100dvh] pb-10" style={{ background: "var(--color-bg)", color: "var(--color-text)" }}>
      <div className="flex items-center gap-3 px-4 pt-4 pb-2">
        <button onClick={() => navigate(-1)} className="w-9 h-9 rounded-full flex items-center justify-center" style={{ background: "var(--color-surface)" }}>
          <CaretLeft size={18} weight="bold" />
        </button>
        <span className="flex-1 text-[15px] font-semibold" style={{ fontFamily: "var(--font-display)" }}>
          @{data.handle}
        </span>
        <DropdownMenu items={[{ label: t("friends.block"), icon: <Prohibit size={16} />, onSelect: handleBlock, danger: true }]} />
      </div>

      {data.profile ? (
        <UserCard
          user={data.profile}
          weightUnit={weightUnit}
          latestWeightKg={null}
          bestLifts={[]}
          weekStreak={0}
          hoursTrained={0}
          workoutsCompleted={0}
          editable={false}
        />
      ) : (
        <div className="mx-4 rounded-[28px] p-8 flex flex-col items-center gap-3 text-center" style={{ background: "var(--color-surface)" }}>
          <Lock size={32} color="var(--color-neutral-500)" />
          <div className="text-base font-semibold">{data.name || `@${data.handle}`}</div>
          <div className="text-sm" style={{ color: "var(--color-neutral-500)" }}>
            This account is private. Follow to see their workouts and profile.
          </div>
        </div>
      )}

      <div className="px-4 mt-4">
        {data.followStatus === "none" && (
          <button disabled={busy} onClick={handleFollow} className="btn-primary w-full h-12 flex items-center justify-center gap-2">
            <UserCirclePlus size={18} weight="bold" />
            Follow
          </button>
        )}
        {data.followStatus === "pending" && (
          <button disabled={busy} onClick={handleUnfollow} className="w-full h-12 rounded-full flex items-center justify-center gap-2" style={{ background: "var(--color-surface)", color: "var(--color-neutral-400)" }}>
            <Clock size={18} weight="bold" />
            Request pending, cancel
          </button>
        )}
        {data.followStatus === "accepted" && (
          <button disabled={busy} onClick={handleUnfollow} className="w-full h-12 rounded-full flex items-center justify-center gap-2" style={{ background: "var(--color-surface)" }}>
            <UserCircleMinus size={18} weight="bold" />
            Unfollow
          </button>
        )}
      </div>

      {data.profile && programs.length > 0 && (
        <div className="px-4 mt-6 flex flex-col gap-2">
          <div className="text-[13px] font-semibold px-1" style={{ color: "var(--color-neutral-400)" }}>
            Splits
          </div>
          {(() => {
            const authorIsPremium = data.profile.isPremium;
            return (showAllRoutines ? programs : programs.slice(0, COLLAPSED_ROUTINE_COUNT)).map((p) => (
            <div key={p.id} className="flex items-center gap-3 rounded-2xl px-4 py-3" style={{ background: "var(--color-surface)" }}>
              <button
                onClick={() => {
                  saveReturnScroll();
                  navigate(`/routine/${p.id}/view`);
                }}
                className="flex items-center gap-2.5 flex-1 min-w-0 text-left"
              >
                <div className="flex-1 min-w-0">
                  <div className="text-sm font-medium truncate">{p.name}</div>
                  {p.description && (
                    <div className="text-xs truncate" style={{ color: "var(--color-neutral-500)" }}>
                      {p.description}
                    </div>
                  )}
                </div>
                <MagnifyingGlass size={15} className="shrink-0" color="var(--color-neutral-500)" />
              </button>
              {authorIsPremium ? (
                <div
                  className="shrink-0 h-9 px-3.5 rounded-full text-[13px] flex items-center gap-1.5"
                  style={{ background: "var(--color-neutral-900)", color: "var(--color-neutral-500)" }}
                  title="Premium member's split — can't be copied"
                >
                  <Lock size={14} /> Premium
                </div>
              ) : (
                <button
                  onClick={() => handleCopyProgram(p)}
                  disabled={copyingId === p.id}
                  className="shrink-0 h-9 px-3.5 rounded-full text-[13px] flex items-center gap-1.5"
                  style={{ background: "var(--color-neutral-900)" }}
                >
                  {copiedId === p.id ? (
                    <>
                      <Check size={14} weight="bold" color="var(--neon)" /> Copied
                    </>
                  ) : (
                    <>
                      <Copy size={14} /> Copy
                    </>
                  )}
                </button>
              )}
            </div>
            ));
          })()}
          {!showAllRoutines && programs.length > COLLAPSED_ROUTINE_COUNT && (
            <button onClick={() => setShowAllRoutines(true)} className="h-10 rounded-full text-[13px] font-semibold" style={{ background: "var(--color-surface)", color: "var(--color-accent)" }}>
              Show more
            </button>
          )}
        </div>
      )}

      {data.profile && (
        <div className="px-4 mt-6 flex flex-col gap-2">
          <div className="text-[13px] font-semibold px-1" style={{ color: "var(--color-neutral-400)" }}>
            Workout history
          </div>
          {sessions.length === 0 ? (
            <div className="text-sm px-1" style={{ color: "var(--color-neutral-500)" }}>
              No completed workouts yet.
            </div>
          ) : (
            sessions.map((s) => (
              <WorkoutFeedRow key={s.id} session={s} selfId={null} weightUnit={weightUnit} onOpenMedia={(items, index) => setLightbox({ items, index })} />
            ))
          )}
        </div>
      )}
      {lightbox && <MediaViewer items={lightbox.items} initialIndex={lightbox.index} onClose={() => setLightbox(null)} />}
      {dialog}
    </div>
  );
}
