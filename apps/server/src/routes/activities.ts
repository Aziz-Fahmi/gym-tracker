import { Router } from "express";
import { prisma } from "../lib/prisma";
import { asyncHandler } from "../lib/asyncHandler";
import { persistDataUrl } from "../lib/mediaStorage";
import { matchesSearch } from "../lib/search";

export const activitiesRouter = Router();

// Only compares against the shared library plus this user's own custom rows —
// see exercises.ts's findDuplicateName for why.
async function findDuplicateName(userId: string, name: string, excludeId?: string) {
  const visible = await prisma.activity.findMany({ where: { OR: [{ isCustom: false }, { createdById: userId }] } });
  return visible.find((a) => a.id !== excludeId && a.name.toLowerCase() === name.trim().toLowerCase());
}

// `imageUrl` is kept in sync as `imageUrls[0]` so every other consumer (list
// icons, pickers) that only reads the single field keeps working unchanged.
function toDto(activity: { imageUrls: string | null; [key: string]: unknown }, favoriteIds?: Set<string>) {
  const imageUrls: string[] | null = activity.imageUrls ? JSON.parse(activity.imageUrls) : null;
  return { ...activity, imageUrls, isFavorite: favoriteIds?.has(activity.id as string) ?? false };
}

async function getFavoriteIds(userId: string): Promise<Set<string>> {
  const rows = await prisma.activityFavorite.findMany({ where: { userId }, select: { activityId: true } });
  return new Set(rows.map((r) => r.activityId));
}

// GET /api/activities?search=
activitiesRouter.get(
  "/",
  asyncHandler(async (req, res) => {
    const user = req.user!;
    const { search } = req.query as Record<string, string | undefined>;
    const activities = await prisma.activity.findMany({
      where: { OR: [{ isCustom: false }, { createdById: user.id }] },
      orderBy: { name: "asc" },
    });
    const searched = search ? activities.filter((a) => matchesSearch(a.name, search)) : activities;
    const favoriteIds = await getFavoriteIds(user.id);
    const dtos = searched.map((a) => toDto(a, favoriteIds));
    // Stable sort — favorites bubble to the top, same as exercises.
    dtos.sort((a, b) => Number(b.isFavorite) - Number(a.isFavorite));
    res.json(dtos);
  })
);

// POST /api/activities/:id/favorite — star an activity (idempotent)
activitiesRouter.post(
  "/:id/favorite",
  asyncHandler(async (req, res) => {
    const user = req.user!;
    const activity = await prisma.activity.findFirst({
      where: { id: req.params.id, OR: [{ isCustom: false }, { createdById: user.id }] },
    });
    if (!activity) return res.status(404).json({ error: "Activity not found" });

    await prisma.activityFavorite.upsert({
      where: { userId_activityId: { userId: user.id, activityId: activity.id } },
      create: { userId: user.id, activityId: activity.id },
      update: {},
    });
    res.status(204).send();
  })
);

// DELETE /api/activities/:id/favorite — unstar
activitiesRouter.delete(
  "/:id/favorite",
  asyncHandler(async (req, res) => {
    const user = req.user!;
    await prisma.activityFavorite.deleteMany({ where: { userId: user.id, activityId: req.params.id } });
    res.status(204).send();
  })
);

// POST /api/activities  (custom activity, e.g. "Cycling")
activitiesRouter.post(
  "/",
  asyncHandler(async (req, res) => {
    const { name, icon, imageUrl, imageUrls, hasDistance } = req.body as {
      name: string;
      icon?: string | null;
      imageUrl?: string | null;
      imageUrls?: string[] | null;
      hasDistance?: boolean;
    };
    if (!name) return res.status(400).json({ error: "name is required" });

    const user = req.user!;
    if (await findDuplicateName(user.id, name)) {
      return res.status(409).json({ error: `An activity named "${name.trim()}" already exists` });
    }

    const persistedUrls = imageUrls?.length
      ? await Promise.all(imageUrls.map((u) => persistDataUrl(user.id, u) as Promise<string>))
      : null;
    const persistedImageUrl = persistedUrls?.length ? persistedUrls[0] : (await persistDataUrl(user.id, imageUrl)) ?? null;
    const activity = await prisma.activity.create({
      data: {
        name: name.trim(),
        icon: icon ?? null,
        imageUrl: persistedImageUrl,
        imageUrls: persistedUrls?.length ? JSON.stringify(persistedUrls) : null,
        hasDistance: hasDistance ?? true,
        isCustom: true,
        createdById: user.id,
      },
    });
    res.status(201).json(toDto(activity));
  })
);

// PATCH /api/activities/:id  (edit name and/or photos)
activitiesRouter.patch(
  "/:id",
  asyncHandler(async (req, res) => {
    const { name, icon, imageUrl, imageUrls, hasDistance } = req.body as {
      name?: string;
      icon?: string | null;
      imageUrl?: string | null;
      imageUrls?: string[] | null;
      hasDistance?: boolean;
    };

    const user = req.user!;
    const existing = await prisma.activity.findUnique({ where: { id: req.params.id } });
    if (!existing) return res.status(404).json({ error: "Activity not found" });
    // Same rule as exercises.ts: the shared library is admin-only to edit;
    // a custom activity stays scoped to whoever created it.
    const isOwnCustom = existing.isCustom && existing.createdById === user.id;
    if (!isOwnCustom && !user.isAdmin) {
      return res.status(404).json({ error: "Activity not found" });
    }

    if (name) {
      const dupe = await findDuplicateName(user.id, name, req.params.id);
      if (dupe) {
        return res.status(409).json({ error: `An activity named "${name.trim()}" already exists` });
      }
    }

    const persistedUrls =
      imageUrls !== undefined && imageUrls?.length
        ? await Promise.all(imageUrls.map((u) => persistDataUrl(user.id, u) as Promise<string>))
        : imageUrls;
    const persistedImageUrl =
      persistedUrls !== undefined ? (persistedUrls?.length ? persistedUrls[0] : null) : await persistDataUrl(user.id, imageUrl);
    const activity = await prisma.activity.update({
      where: { id: req.params.id },
      data: {
        name: name?.trim(),
        icon,
        imageUrl: persistedImageUrl,
        imageUrls: persistedUrls !== undefined ? (persistedUrls?.length ? JSON.stringify(persistedUrls) : null) : undefined,
        hasDistance,
      },
    });
    res.json(toDto(activity));
  })
);

// DELETE /api/activities/:id
activitiesRouter.delete(
  "/:id",
  asyncHandler(async (req, res) => {
    const user = req.user!;
    const existing = await prisma.activity.findUnique({ where: { id: req.params.id } });
    if (!existing) return res.status(404).json({ error: "Activity not found" });
    const isOwnCustom = existing.isCustom && existing.createdById === user.id;
    if (!isOwnCustom && !user.isAdmin) {
      return res.status(404).json({ error: "Activity not found" });
    }

    await prisma.activity.delete({ where: { id: req.params.id } });
    res.status(204).send();
  })
);
