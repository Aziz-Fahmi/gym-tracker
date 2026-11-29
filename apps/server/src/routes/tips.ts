import { Router } from "express";
import { prisma } from "../lib/prisma";
import { asyncHandler } from "../lib/asyncHandler";

export const tipsRouter = Router();

// Returns true (and has already sent the 403) when the caller isn't an
// admin — every admin route below does `if (isNotAdmin(req, res)) return;`
// right at the top, same early-return shape as powerSplit.ts's own check.
function isNotAdmin(req: { user?: { isAdmin?: boolean } }, res: { status: (code: number) => { json: (body: unknown) => void } }): boolean {
  if (req.user?.isAdmin) return false;
  res.status(403).json({ error: "Admin only" });
  return true;
}

// GET /api/tips/categories — every category with its tip count, ordered for
// display. Public to any signed-in user (library browsing, no coach gate).
tipsRouter.get(
  "/categories",
  asyncHandler(async (_req, res) => {
    const categories = await prisma.tipCategory.findMany({
      orderBy: { order: "asc" },
      include: { _count: { select: { tips: true } } },
    });
    res.json(categories.map((c) => ({ id: c.id, name: c.name, icon: c.icon, color: c.color, order: c.order, tipCount: c._count.tips })));
  })
);

// GET /api/tips/categories/:id — a category plus its tips (title only; full
// body is fetched per-tip from GET /api/tips/:id to keep this list light).
// Favorited tips (for the current user) sort to the top, same convention as
// ExerciseFavorite in routes/exercises.ts — everything else keeps its
// existing order underneath.
tipsRouter.get(
  "/categories/:id",
  asyncHandler(async (req, res) => {
    const category = await prisma.tipCategory.findUnique({
      where: { id: req.params.id },
      include: { tips: { orderBy: { order: "asc" } } },
    });
    if (!category) return res.status(404).json({ error: "Category not found" });

    const favoriteRows = await prisma.tipFavorite.findMany({
      where: { userId: req.user!.id, tip: { categoryId: category.id } },
      select: { tipId: true },
    });
    const favoriteIds = new Set(favoriteRows.map((r) => r.tipId));

    const tips = category.tips.map((t) => ({ id: t.id, title: t.title, isFavorite: favoriteIds.has(t.id) }));
    tips.sort((a, b) => Number(b.isFavorite) - Number(a.isFavorite));

    res.json({
      id: category.id,
      name: category.name,
      icon: category.icon,
      color: category.color,
      tips,
    });
  })
);

// GET /api/tips/daily — today's tip, the same one all day no matter how many
// times this is called, different per user so everyone isn't staring at the
// identical fact. Purely derived (no stored "tip of the day" row to roll
// over at midnight) — a simple string hash of today's date + userId, modulo
// the total tip count, indexed into every tip ordered by (category.order,
// tip.order, id) for a stable, reproducible sequence.
function hashString(s: string): number {
  let h = 0;
  for (let i = 0; i < s.length; i++) {
    h = (h * 31 + s.charCodeAt(i)) >>> 0;
  }
  return h;
}

tipsRouter.get(
  "/daily",
  asyncHandler(async (req, res) => {
    const tips = await prisma.tip.findMany({
      orderBy: [{ category: { order: "asc" } }, { order: "asc" }, { id: "asc" }],
      include: { category: true },
    });
    if (tips.length === 0) return res.json(null);
    const todayKey = new Date().toISOString().slice(0, 10); // YYYY-MM-DD, UTC — stable for the whole day
    const index = hashString(`${todayKey}:${req.user!.id}`) % tips.length;
    const tip = tips[index];
    res.json({
      id: tip.id,
      title: tip.title,
      body: tip.body,
      source: tip.source,
      sourceUrl: tip.sourceUrl,
      category: { id: tip.category.id, name: tip.category.name, icon: tip.category.icon, color: tip.category.color },
    });
  })
);

// GET /api/tips/:id — full tip detail, including source + its category (for
// the icon/color shown on the detail page).
tipsRouter.get(
  "/:id",
  asyncHandler(async (req, res) => {
    const tip = await prisma.tip.findUnique({ where: { id: req.params.id }, include: { category: true } });
    if (!tip) return res.status(404).json({ error: "Tip not found" });
    const favorite = await prisma.tipFavorite.findUnique({ where: { userId_tipId: { userId: req.user!.id, tipId: tip.id } } });
    res.json({
      id: tip.id,
      title: tip.title,
      body: tip.body,
      source: tip.source,
      sourceUrl: tip.sourceUrl,
      isFavorite: Boolean(favorite),
      category: { id: tip.category.id, name: tip.category.name, icon: tip.category.icon, color: tip.category.color },
    });
  })
);

// POST /api/tips/:id/favorite — star a tip (idempotent)
tipsRouter.post(
  "/:id/favorite",
  asyncHandler(async (req, res) => {
    const user = req.user!;
    const tip = await prisma.tip.findUnique({ where: { id: req.params.id } });
    if (!tip) return res.status(404).json({ error: "Tip not found" });
    await prisma.tipFavorite.upsert({
      where: { userId_tipId: { userId: user.id, tipId: tip.id } },
      create: { userId: user.id, tipId: tip.id },
      update: {},
    });
    res.status(204).send();
  })
);

// DELETE /api/tips/:id/favorite — unstar
tipsRouter.delete(
  "/:id/favorite",
  asyncHandler(async (req, res) => {
    const user = req.user!;
    await prisma.tipFavorite.deleteMany({ where: { userId: user.id, tipId: req.params.id } });
    res.status(204).send();
  })
);

// ---- Admin: categories ----

tipsRouter.post(
  "/categories",
  asyncHandler(async (req, res) => {
    if (isNotAdmin(req, res)) return;
    const { name, icon, color, order } = req.body as { name?: string; icon?: string; color?: string; order?: number };
    if (!name || !icon || !color) return res.status(400).json({ error: "name, icon and color are required" });
    const category = await prisma.tipCategory.create({ data: { name, icon, color, order: order ?? 0 } });
    res.status(201).json(category);
  })
);

tipsRouter.patch(
  "/categories/:id",
  asyncHandler(async (req, res) => {
    if (isNotAdmin(req, res)) return;
    const { name, icon, color, order } = req.body as { name?: string; icon?: string; color?: string; order?: number };
    const category = await prisma.tipCategory.update({
      where: { id: req.params.id },
      data: { name, icon, color, order },
    });
    res.json(category);
  })
);

tipsRouter.delete(
  "/categories/:id",
  asyncHandler(async (req, res) => {
    if (isNotAdmin(req, res)) return;
    await prisma.tipCategory.delete({ where: { id: req.params.id } }); // cascades to its tips
    res.json({ ok: true });
  })
);

// ---- Admin: tips ----

tipsRouter.post(
  "/",
  asyncHandler(async (req, res) => {
    if (isNotAdmin(req, res)) return;
    const { categoryId, title, body, source, sourceUrl, order } = req.body as {
      categoryId?: string;
      title?: string;
      body?: string;
      source?: string;
      sourceUrl?: string | null;
      order?: number;
    };
    if (!categoryId || !title || !body || !source) {
      return res.status(400).json({ error: "categoryId, title, body and source are required" });
    }
    const tip = await prisma.tip.create({ data: { categoryId, title, body, source, sourceUrl: sourceUrl ?? null, order: order ?? 0 } });
    res.status(201).json(tip);
  })
);

tipsRouter.patch(
  "/:id",
  asyncHandler(async (req, res) => {
    if (isNotAdmin(req, res)) return;
    const { categoryId, title, body, source, sourceUrl, order } = req.body as {
      categoryId?: string;
      title?: string;
      body?: string;
      source?: string;
      sourceUrl?: string | null;
      order?: number;
    };
    const tip = await prisma.tip.update({
      where: { id: req.params.id },
      data: { categoryId, title, body, source, sourceUrl, order },
    });
    res.json(tip);
  })
);

tipsRouter.delete(
  "/:id",
  asyncHandler(async (req, res) => {
    if (isNotAdmin(req, res)) return;
    await prisma.tip.delete({ where: { id: req.params.id } });
    res.json({ ok: true });
  })
);
