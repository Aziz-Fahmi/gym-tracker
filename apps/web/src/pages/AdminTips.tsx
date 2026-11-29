import { useEffect, useState } from "react";
import { CaretDown, CaretUp, PencilSimple, Plus, Trash, X } from "@phosphor-icons/react";
import {
  createTip,
  createTipCategory,
  deleteTip,
  deleteTipCategory,
  getTipCategories,
  getTipCategory,
  TipCategoryDetail,
  TipCategorySummary,
  TipDetail,
  getTip,
  updateTip,
  updateTipCategory,
} from "../api";
import { BackButton } from "../components/BackButton";
import { useConfirm } from "../components/ConfirmDialog";
import { getTipIcon, TIP_ICON_KEYS } from "../lib/tipIcons";

const inputStyle = { background: "var(--color-neutral-900)", border: "1px solid var(--color-divider)" };

interface CategoryForm {
  id: string | null;
  name: string;
  icon: string;
  color: string;
}

interface TipForm {
  id: string | null;
  categoryId: string;
  title: string;
  body: string;
  source: string;
  sourceUrl: string;
}

const EMPTY_CATEGORY_FORM: CategoryForm = { id: null, name: "", icon: TIP_ICON_KEYS[0], color: "#e2ff1a" };

function emptyTipForm(categoryId: string): TipForm {
  return { id: null, categoryId, title: "", body: "", source: "", sourceUrl: "" };
}

// Simple CRUD surface for the Tips library — add/edit/remove categories and
// their tips directly, no code change needed to grow the content over time.
export default function AdminTips() {
  const { confirm, dialog } = useConfirm();
  const [categories, setCategories] = useState<TipCategorySummary[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [expandedDetail, setExpandedDetail] = useState<TipCategoryDetail | null>(null);
  const [categoryForm, setCategoryForm] = useState<CategoryForm | null>(null);
  const [tipForm, setTipForm] = useState<TipForm | null>(null);
  const [saving, setSaving] = useState(false);

  function refresh() {
    getTipCategories()
      .then(setCategories)
      .catch((e) => setError((e as Error).message));
  }

  useEffect(refresh, []);

  async function toggleExpand(id: string) {
    if (expandedId === id) {
      setExpandedId(null);
      setExpandedDetail(null);
      return;
    }
    setExpandedId(id);
    try {
      setExpandedDetail(await getTipCategory(id));
    } catch (e) {
      setError((e as Error).message);
    }
  }

  async function refreshExpanded() {
    if (!expandedId) return;
    setExpandedDetail(await getTipCategory(expandedId));
  }

  async function handleSaveCategory() {
    if (!categoryForm || !categoryForm.name.trim()) return;
    setSaving(true);
    try {
      if (categoryForm.id) {
        await updateTipCategory(categoryForm.id, { name: categoryForm.name.trim(), icon: categoryForm.icon, color: categoryForm.color });
      } else {
        await createTipCategory({ name: categoryForm.name.trim(), icon: categoryForm.icon, color: categoryForm.color, order: categories.length });
      }
      setCategoryForm(null);
      refresh();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSaving(false);
    }
  }

  async function handleDeleteCategory(c: TipCategorySummary) {
    const ok = await confirm(`Delete "${c.name}" and all ${c.tipCount} of its tips? This can't be undone.`);
    if (!ok) return;
    try {
      await deleteTipCategory(c.id);
      if (expandedId === c.id) {
        setExpandedId(null);
        setExpandedDetail(null);
      }
      refresh();
    } catch (e) {
      setError((e as Error).message);
    }
  }

  async function openTipEditor(tipId: string) {
    try {
      const tip: TipDetail = await getTip(tipId);
      setTipForm({ id: tip.id, categoryId: tip.category.id, title: tip.title, body: tip.body, source: tip.source, sourceUrl: tip.sourceUrl ?? "" });
    } catch (e) {
      setError((e as Error).message);
    }
  }

  async function handleSaveTip() {
    if (!tipForm || !tipForm.title.trim() || !tipForm.body.trim() || !tipForm.source.trim()) return;
    setSaving(true);
    try {
      const body = {
        categoryId: tipForm.categoryId,
        title: tipForm.title.trim(),
        body: tipForm.body.trim(),
        source: tipForm.source.trim(),
        sourceUrl: tipForm.sourceUrl.trim() || null,
      };
      if (tipForm.id) await updateTip(tipForm.id, body);
      else await createTip(body);
      setTipForm(null);
      await refreshExpanded();
      refresh();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSaving(false);
    }
  }

  async function handleDeleteTip(id: string, title: string) {
    const ok = await confirm(`Delete the tip "${title}"? This can't be undone.`);
    if (!ok) return;
    try {
      await deleteTip(id);
      await refreshExpanded();
      refresh();
    } catch (e) {
      setError((e as Error).message);
    }
  }

  return (
    <div className="min-h-screen px-4 pb-10 max-w-lg mx-auto flex flex-col gap-4" style={{ background: "var(--color-bg)", color: "var(--color-text)" }}>
      <div className="flex items-center gap-3 pt-3">
        <BackButton variant="plain" />
        <div className="text-2xl font-semibold" style={{ fontFamily: "var(--font-display)" }}>
          Tips
        </div>
      </div>

      {error && (
        <p className="text-sm" style={{ color: "var(--danger)" }}>
          {error}
        </p>
      )}

      <button
        onClick={() => setCategoryForm(EMPTY_CATEGORY_FORM)}
        className="h-11 rounded-2xl flex items-center justify-center gap-1.5 text-sm font-semibold"
        style={{ background: "var(--color-surface)" }}
      >
        <Plus size={15} weight="bold" />
        New category
      </button>

      <div className="flex flex-col gap-2">
        {categories.map((c) => {
          const Icon = getTipIcon(c.icon);
          const expanded = expandedId === c.id;
          return (
            <div key={c.id} className="rounded-2xl overflow-hidden" style={{ background: "var(--color-surface)" }}>
              <button onClick={() => toggleExpand(c.id)} className="w-full flex items-center gap-3 px-3.5 py-3 text-left">
                <span className="w-9 h-9 rounded-full flex items-center justify-center shrink-0" style={{ background: `color-mix(in oklab, ${c.color} 22%, var(--color-neutral-900))` }}>
                  <Icon size={18} weight="duotone" color={c.color} />
                </span>
                <div className="flex-1 min-w-0">
                  <div className="text-sm font-semibold truncate">{c.name}</div>
                  <div className="text-[12px]" style={{ color: "var(--color-neutral-500)" }}>
                    {c.tipCount} tip{c.tipCount === 1 ? "" : "s"}
                  </div>
                </div>
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    setCategoryForm({ id: c.id, name: c.name, icon: c.icon, color: c.color });
                  }}
                  aria-label="Edit category"
                  className="w-8 h-8 rounded-full flex items-center justify-center shrink-0"
                  style={{ background: "var(--color-neutral-900)" }}
                >
                  <PencilSimple size={13} />
                </button>
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    handleDeleteCategory(c);
                  }}
                  aria-label="Delete category"
                  className="w-8 h-8 rounded-full flex items-center justify-center shrink-0"
                  style={{ background: "var(--color-neutral-900)" }}
                >
                  <Trash size={13} color="var(--danger)" />
                </button>
                {expanded ? <CaretUp size={14} /> : <CaretDown size={14} />}
              </button>

              {expanded && (
                <div className="px-3.5 pb-3.5 flex flex-col gap-2" style={{ borderTop: "1px solid var(--color-neutral-800)" }}>
                  {expandedDetail?.tips.map((t) => (
                    <div key={t.id} className="flex items-center gap-2 pt-2.5">
                      <span className="flex-1 min-w-0 text-[13px] truncate">{t.title}</span>
                      <button
                        onClick={() => openTipEditor(t.id)}
                        aria-label="Edit tip"
                        className="w-7 h-7 rounded-full flex items-center justify-center shrink-0"
                        style={{ background: "var(--color-neutral-900)" }}
                      >
                        <PencilSimple size={12} />
                      </button>
                      <button
                        onClick={() => handleDeleteTip(t.id, t.title)}
                        aria-label="Delete tip"
                        className="w-7 h-7 rounded-full flex items-center justify-center shrink-0"
                        style={{ background: "var(--color-neutral-900)" }}
                      >
                        <Trash size={12} color="var(--danger)" />
                      </button>
                    </div>
                  ))}
                  <button
                    onClick={() => setTipForm(emptyTipForm(c.id))}
                    className="h-9 mt-1 rounded-xl flex items-center justify-center gap-1.5 text-[13px] font-semibold"
                    style={{ background: "var(--color-neutral-900)" }}
                  >
                    <Plus size={13} weight="bold" />
                    New tip in {c.name}
                  </button>
                </div>
              )}
            </div>
          );
        })}
      </div>

      {categoryForm && (
        <div className="fixed inset-0 z-50 flex items-center p-4" style={{ background: "rgba(0,0,0,.7)" }} onClick={() => setCategoryForm(null)}>
          <div
            className="w-full max-w-lg mx-auto rounded-[24px] p-5 flex flex-col gap-3"
            style={{ background: "var(--color-surface)" }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <span className="text-base font-semibold">{categoryForm.id ? "Edit category" : "New category"}</span>
              <button onClick={() => setCategoryForm(null)} className="w-8 h-8 rounded-full flex items-center justify-center" style={{ background: "var(--color-neutral-900)" }}>
                <X size={14} />
              </button>
            </div>
            <input
              value={categoryForm.name}
              onChange={(e) => setCategoryForm({ ...categoryForm, name: e.target.value })}
              placeholder="Name, e.g. Nutrition"
              className="h-11 px-3.5 rounded-xl text-sm outline-none"
              style={inputStyle}
            />
            <div className="flex gap-2">
              <select
                value={categoryForm.icon}
                onChange={(e) => setCategoryForm({ ...categoryForm, icon: e.target.value })}
                className="flex-1 h-11 px-3.5 rounded-xl text-sm outline-none"
                style={inputStyle}
              >
                {TIP_ICON_KEYS.map((k) => (
                  <option key={k} value={k}>
                    {k}
                  </option>
                ))}
              </select>
              <input
                type="color"
                value={categoryForm.color}
                onChange={(e) => setCategoryForm({ ...categoryForm, color: e.target.value })}
                className="w-11 h-11 rounded-xl shrink-0"
                style={{ border: "1px solid var(--color-divider)", background: "transparent" }}
              />
            </div>
            <button onClick={handleSaveCategory} disabled={saving || !categoryForm.name.trim()} className="btn-primary h-11 text-sm mt-1">
              Save
            </button>
          </div>
        </div>
      )}

      {tipForm && (
        <div className="fixed inset-0 z-50 flex items-center p-4" style={{ background: "rgba(0,0,0,.7)" }} onClick={() => setTipForm(null)}>
          <div
            className="w-full max-w-lg mx-auto rounded-[24px] p-5 flex flex-col gap-3 max-h-[85vh] overflow-y-auto"
            style={{ background: "var(--color-surface)" }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <span className="text-base font-semibold">{tipForm.id ? "Edit tip" : "New tip"}</span>
              <button onClick={() => setTipForm(null)} className="w-8 h-8 rounded-full flex items-center justify-center" style={{ background: "var(--color-neutral-900)" }}>
                <X size={14} />
              </button>
            </div>
            <input
              value={tipForm.title}
              onChange={(e) => setTipForm({ ...tipForm, title: e.target.value })}
              placeholder="Title"
              className="h-11 px-3.5 rounded-xl text-sm outline-none"
              style={inputStyle}
            />
            <textarea
              value={tipForm.body}
              onChange={(e) => setTipForm({ ...tipForm, body: e.target.value })}
              placeholder="Full tip text"
              rows={5}
              className="px-3.5 py-3 rounded-xl text-sm outline-none resize-none"
              style={inputStyle}
            />
            <input
              value={tipForm.source}
              onChange={(e) => setTipForm({ ...tipForm, source: e.target.value })}
              placeholder="Source, e.g. Sleep Foundation"
              className="h-11 px-3.5 rounded-xl text-sm outline-none"
              style={inputStyle}
            />
            <input
              value={tipForm.sourceUrl}
              onChange={(e) => setTipForm({ ...tipForm, sourceUrl: e.target.value })}
              placeholder="Source URL (optional)"
              className="h-11 px-3.5 rounded-xl text-sm outline-none"
              style={inputStyle}
            />
            <button
              onClick={handleSaveTip}
              disabled={saving || !tipForm.title.trim() || !tipForm.body.trim() || !tipForm.source.trim()}
              className="btn-primary h-11 text-sm mt-1"
            >
              Save
            </button>
          </div>
        </div>
      )}
      {dialog}
    </div>
  );
}
