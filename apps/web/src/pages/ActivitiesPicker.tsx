import { Fragment, useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useActiveWorkoutBar } from "../lib/useActiveWorkoutBar";
import { Camera, Plus, X, MagnifyingGlass, PencilSimple, PersonSimpleRun, Star, Trash } from "@phosphor-icons/react";
import {
  ActivityDto,
  createActivity,
  deleteActivity,
  favoriteActivity,
  getActivities,
  getUser,
  startActivityLog,
  unfavoriteActivity,
  updateActivity,
  UserDto,
} from "../api";
import { BackButton } from "../components/BackButton";
import { Nav } from "../components/Nav";
import { DropdownMenu } from "../components/DropdownMenu";
import { EmptyState } from "../components/FeedSection";
import { useConfirm } from "../components/ConfirmDialog";
import { ACTIVITY_ICON_KEYS, ACTIVITY_ICON_LIBRARY, getActivityIcon } from "../lib/activityIcons";
import { useT } from "../i18n/I18nContext";
import { NAME_MAX_LENGTH, useCharLimitWarning } from "../lib/inputLimits";
import { InlineFieldWarning } from "../components/Toast";

// Navigating into a started activity's detail page is a real route change,
// so this page unmounts — without this, coming back from it always lands
// back on an empty search with favorites-only off, instead of wherever you
// actually were filtering/browsing.
const FILTER_STATE_KEY = "gt-activities-picker-state";

interface ActivitiesFilterState {
  search: string;
  favoritesOnly: boolean;
}

function loadActivitiesFilterState(): ActivitiesFilterState {
  try {
    const raw = sessionStorage.getItem(FILTER_STATE_KEY);
    if (raw) return JSON.parse(raw) as ActivitiesFilterState;
  } catch {
    // ignore — just start from defaults
  }
  return { search: "", favoritesOnly: false };
}

interface ActivityForm {
  id: string | null;
  name: string;
  icon: string | null;
  imageUrls: string[];
  hasDistance: boolean;
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

// Rich, app-colored icon grid — icons sit on a neutral chip tinted with the
// app's accent color when unselected, and flip to a solid neon chip (same
// "selected pill" treatment as the range/range-like pickers elsewhere, e.g.
// WeightChart's date-range pills) when picked.
function ActivityIconGrid({ value, onChange }: { value: string | null; onChange: (key: string) => void }) {
  return (
    <div className="grid grid-cols-6 gap-2 max-h-[200px] overflow-y-auto p-0.5">
      {ACTIVITY_ICON_KEYS.map((key) => {
        const IconComp = ACTIVITY_ICON_LIBRARY[key];
        const selected = value === key;
        return (
          <button
            key={key}
            type="button"
            onClick={() => onChange(key)}
            aria-label={key}
            aria-pressed={selected}
            className="w-10 h-10 rounded-xl flex items-center justify-center shrink-0"
            style={{ background: selected ? "var(--neon)" : "var(--color-neutral-900)", color: selected ? "#0a0a0a" : "var(--color-accent)" }}
          >
            <IconComp size={18} weight={selected ? "fill" : "regular"} />
          </button>
        );
      })}
    </div>
  );
}

// Shared by both the "new activity" form (top of page) and the inline "edit"
// form (rendered directly below the activity being edited, mirroring
// ExerciseLibraryPage's same fix — editing used to pop the form to the top,
// disconnected from the row you tapped).
function ActivityFormCard({
  form,
  setForm,
  saving,
  onSave,
  onCancel,
}: {
  form: ActivityForm;
  setForm: (f: ActivityForm) => void;
  saving: boolean;
  onSave: () => void;
  onCancel: () => void;
}) {
  const { t } = useT();
  const [photoBusy, setPhotoBusy] = useState(false);
  const nameWarning = useCharLimitWarning(form.name, NAME_MAX_LENGTH);

  async function handleAddPhotos(files: FileList) {
    setPhotoBusy(true);
    try {
      const added = await Promise.all(Array.from(files).map(readFileAsDataUrl));
      setForm({ ...form, imageUrls: [...form.imageUrls, ...added] });
    } finally {
      setPhotoBusy(false);
    }
  }

  return (
    <div className="mx-4 rounded-[18px] p-3.5 flex flex-col gap-3 animate-gt-rise" style={{ background: "var(--color-surface)" }}>
      <div className="text-sm font-semibold">{form.id ? t("activities.editActivity") : t("activities.newActivity")}</div>
      <div className="relative">
        <input
          autoFocus
          value={form.name}
          onChange={(e) => setForm({ ...form, name: e.target.value })}
          onKeyDown={nameWarning.onKeyDown}
          maxLength={NAME_MAX_LENGTH}
          placeholder={t("activities.activityName")}
          className="w-full h-[46px] px-4 rounded-[14px] text-[15px] outline-none"
          style={{ border: "1px solid var(--color-neutral-800)", background: "var(--color-neutral-900)", color: "var(--color-text)" }}
        />
        {nameWarning.warning && <InlineFieldWarning message={`${NAME_MAX_LENGTH} character limit`} onDone={nameWarning.dismiss} />}
      </div>
      <div className="flex flex-col gap-1.5">
        <span className="text-xs" style={{ color: "var(--color-neutral-500)" }}>
          {t("activities.icon")}
        </span>
        <ActivityIconGrid value={form.icon} onChange={(icon) => setForm({ ...form, icon })} />
      </div>
      <button
        type="button"
        onClick={() => setForm({ ...form, hasDistance: !form.hasDistance })}
        className="flex items-center justify-between h-11 px-3.5 rounded-[14px]"
        style={{ border: "1px solid var(--color-neutral-800)", background: "var(--color-neutral-900)" }}
      >
        <span className="text-sm">{t("activities.tracksDistance")}</span>
        <span
          className="w-10 h-6 rounded-full relative shrink-0 transition-colors"
          style={{ background: form.hasDistance ? "var(--neon)" : "var(--color-neutral-700)" }}
        >
          <span
            className="absolute top-0.5 w-5 h-5 rounded-full transition-all"
            style={{ left: form.hasDistance ? "18px" : "2px", background: "#0a0a0a" }}
          />
        </span>
      </button>
      <div className="flex flex-col gap-1.5">
        <span className="text-xs" style={{ color: "var(--color-neutral-500)" }}>
          {t("activities.photos")}
        </span>
        {form.imageUrls.length > 0 && (
          <div className="flex flex-wrap gap-2.5">
            {form.imageUrls.map((url, i) => (
              <div key={i} className="relative w-16 h-16">
                <img src={url} alt="" className="w-16 h-16 rounded-xl object-cover" />
                <button
                  onClick={() => setForm({ ...form, imageUrls: form.imageUrls.filter((_, j) => j !== i) })}
                  aria-label={t("activities.remove")}
                  className="absolute -top-1.5 -right-1.5 w-[22px] h-[22px] rounded-full flex items-center justify-center text-[11px]"
                  style={{ background: "var(--color-text)", color: "var(--color-bg)" }}
                >
                  <X size={11} weight="bold" />
                </button>
              </div>
            ))}
          </div>
        )}
        {/* Same full-width, centered, dashed-border pill as live workout's
            "Add photo" — not a small square "+" tile. */}
        <label
          className="w-full h-11 rounded-full flex items-center justify-center gap-1.5 text-sm cursor-pointer"
          style={{ border: "1px dashed var(--color-neutral-700)", color: "var(--color-neutral-300)" }}
        >
          <Camera size={16} />
          {photoBusy ? "Uploading…" : t("activities.addPhoto")}
          <input
            type="file"
            accept="image/*"
            multiple
            className="hidden"
            disabled={photoBusy}
            onChange={(e) => {
              if (e.target.files?.length) handleAddPhotos(e.target.files);
              e.target.value = "";
            }}
          />
        </label>
      </div>
      <div className="flex gap-2 justify-end">
        <button onClick={onCancel} className="h-10 px-4 rounded-full text-sm" style={{ border: "1px solid var(--color-divider)" }}>
          {t("activities.cancel")}
        </button>
        <button onClick={onSave} disabled={saving || !form.name.trim()} className="btn-primary h-10 px-4 text-sm">
          {t("activities.saveActivity")}
        </button>
      </div>
    </div>
  );
}

export default function ActivitiesPicker() {
  const navigate = useNavigate();
  const hasFloatingBar = useActiveWorkoutBar();
  const { t } = useT();
  const { confirm, dialog } = useConfirm();
  const [activities, setActivities] = useState<ActivityDto[]>([]);
  const [form, setForm] = useState<ActivityForm | null>(null);
  const [saving, setSaving] = useState(false);
  const [startingId, setStartingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [user, setUser] = useState<UserDto | null>(null);
  const restoredFilters = useRef(loadActivitiesFilterState());
  const [search, setSearch] = useState(restoredFilters.current.search);
  const [favoritesOnly, setFavoritesOnly] = useState(restoredFilters.current.favoritesOnly);

  useEffect(() => {
    refresh();
    getUser()
      .then(setUser)
      .catch(() => {});
  }, []);

  useEffect(() => {
    try {
      sessionStorage.setItem(FILTER_STATE_KEY, JSON.stringify({ search, favoritesOnly }));
    } catch {
      // ignore — worst case the filters just don't survive a remount
    }
  }, [search, favoritesOnly]);

  // Same rule as the exercise library: the shared activities (Running,
  // Cycling, etc.) are admin-only to edit/delete; a custom activity stays
  // editable only by whoever created it.
  function canManage(a: ActivityDto) {
    if (!user) return false;
    if (user.isAdmin) return true;
    return a.isCustom && a.createdById === user.id;
  }

  function refresh() {
    getActivities().then(setActivities).catch((e) => setError(e.message));
  }

  // Same logic as the exercise library's favorite toggle — update locally
  // first (the API already sorts favorites to the front, so refetching after
  // every tap would otherwise visibly reorder the list out from under the
  // user's finger).
  async function handleToggleFavorite(a: ActivityDto) {
    try {
      if (a.isFavorite) await unfavoriteActivity(a.id);
      else await favoriteActivity(a.id);
      setActivities((prev) => prev.map((x) => (x.id === a.id ? { ...x, isFavorite: !a.isFavorite } : x)));
    } catch (e) {
      setError((e as Error).message);
    }
  }

  async function handleSave() {
    if (!form || !form.name.trim()) return;
    setSaving(true);
    try {
      if (form.id) await updateActivity(form.id, { name: form.name.trim(), icon: form.icon, imageUrls: form.imageUrls, hasDistance: form.hasDistance });
      else await createActivity({ name: form.name.trim(), icon: form.icon, imageUrls: form.imageUrls, hasDistance: form.hasDistance });
      setForm(null);
      refresh();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(a: ActivityDto) {
    const ok = await confirm(t("activities.confirmDeleteActivity").replace("{name}", a.name));
    if (!ok) return;
    try {
      await deleteActivity(a.id);
      refresh();
    } catch (e) {
      setError((e as Error).message);
    }
  }

  async function handleStart(a: ActivityDto) {
    setStartingId(a.id);
    try {
      const log = await startActivityLog(a.id);
      navigate(`/activity/${log.id}`);
    } catch (e) {
      setError((e as Error).message);
      setStartingId(null);
    }
  }

  return (
    <div className={`min-h-screen ${hasFloatingBar ? "pb-[184px]" : "pb-28"} max-w-lg mx-auto flex flex-col gap-4`} style={{ background: "var(--color-bg)", color: "var(--color-text)" }}>
      <Nav />
      <div className="sticky top-0 z-20 flex items-center gap-3 px-4 pt-3 pb-2" style={{ background: "var(--color-bg)" }}>
        <BackButton variant="plain" />
        <div className="text-[28px] font-semibold" style={{ fontFamily: "var(--font-display)" }}>
          {t("activities.title")}
        </div>
      </div>

      {error && (
        <p className="text-sm px-4" style={{ color: "var(--danger)" }}>
          {error}
        </p>
      )}

      <div className="px-4 flex items-center gap-2">
        <div className="relative flex-1">
          <MagnifyingGlass size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2" color="var(--color-neutral-500)" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={t("activities.search")}
            className="w-full h-11 pl-10 pr-3.5 rounded-full text-sm outline-none"
            style={{ border: "1px solid var(--color-neutral-800)", background: "var(--color-surface)", color: "var(--color-text)" }}
          />
        </div>
        <button
          onClick={() => setFavoritesOnly((v) => !v)}
          aria-label={t("library.favoritesOnly")}
          title={t("library.favoritesOnly")}
          className="w-11 h-11 rounded-full flex items-center justify-center shrink-0"
          style={{ background: favoritesOnly ? "var(--neon)" : "var(--color-surface)", color: favoritesOnly ? "#0a0a0a" : "var(--color-text)" }}
        >
          <Star size={19} weight={favoritesOnly ? "fill" : "bold"} />
        </button>
      </div>

      <div className="px-4 flex flex-col gap-1.5">
        {activities
          .filter((a) => a.name.toLowerCase().includes(search.trim().toLowerCase()))
          .filter((a) => !favoritesOnly || a.isFavorite)
          .map((a) => {
          const Icon = getActivityIcon(a);
          return (
            <Fragment key={a.id}>
              <div className="flex items-center gap-3 pl-3 pr-1.5 py-2.5 rounded-[18px]" style={{ background: "var(--color-surface)" }}>
                <span className="w-[42px] h-[42px] rounded-full flex items-center justify-center shrink-0" style={{ background: "var(--color-neutral-900)" }}>
                  <Icon size={20} color="var(--color-accent)" />
                </span>
                <span className="flex-1 min-w-0 text-[15px] whitespace-nowrap overflow-hidden text-ellipsis">{a.name}</span>
                <button
                  onClick={() => handleToggleFavorite(a)}
                  aria-label={a.isFavorite ? t("library.unfavorite") : t("library.favorite")}
                  className="shrink-0 w-9 h-9 rounded-full flex items-center justify-center"
                  style={{ background: "var(--color-neutral-900)" }}
                >
                  <Star size={16} weight={a.isFavorite ? "fill" : "regular"} color={a.isFavorite ? "#facc15" : "var(--color-neutral-400)"} />
                </button>
                <button
                  onClick={() => handleStart(a)}
                  disabled={startingId === a.id}
                  className="btn-primary shrink-0 h-9 px-3.5 text-[13px] whitespace-nowrap"
                >
                  {startingId === a.id ? t("activities.starting") : t("activities.start")}
                </button>
                {canManage(a) && (
                  <DropdownMenu
                    items={[
                      { label: t("activities.edit"), icon: <PencilSimple size={16} />, onSelect: () => setForm({ id: a.id, name: a.name, icon: a.icon, imageUrls: a.imageUrls ?? [], hasDistance: a.hasDistance }) },
                      { label: t("activities.delete"), icon: <Trash size={16} />, onSelect: () => handleDelete(a), danger: true },
                    ]}
                  />
                )}
              </div>
              {form && form.id === a.id && (
                <ActivityFormCard form={form} setForm={setForm} saving={saving} onSave={handleSave} onCancel={() => setForm(null)} />
              )}
            </Fragment>
          );
        })}
        {activities.length === 0 && !form && (
          <EmptyState
            icon={PersonSimpleRun}
            title={t("activities.noActivitiesYet")}
            message={t("activities.noActivitiesYetDesc")}
            action={{ label: t("activities.newActivity"), onClick: () => setForm({ id: null, name: "", icon: null, imageUrls: [], hasDistance: true }) }}
          />
        )}
      </div>

      {/* Below the list, not above it — this is "add a new one" after
          browsing what's already there, not the first thing offered. Also
          thinner than before (a dashed outline, not a solid primary button)
          since it's a secondary action now, same treatment as live workout's
          own "Add Activity"/"Add exercise" buttons. */}
      {activities.length > 0 && (
        <div className="px-4">
          <button
            onClick={() => setForm(form && form.id === null ? null : { id: null, name: "", icon: null, imageUrls: [], hasDistance: true })}
            className="w-full h-11 rounded-full text-sm font-medium flex items-center justify-center gap-1.5"
            style={{ border: "1px dashed var(--color-neutral-700)", color: "var(--color-neutral-300)" }}
          >
            {form && form.id === null ? <X size={14} /> : <Plus size={14} />}
            {form && form.id === null ? t("activities.cancel") : t("activities.newActivity")}
          </button>
        </div>
      )}

      {form && form.id === null && (
        <ActivityFormCard form={form} setForm={setForm} saving={saving} onSave={handleSave} onCancel={() => setForm(null)} />
      )}
      {dialog}
    </div>
  );
}
