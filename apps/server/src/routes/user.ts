import { Router } from "express";
import { prisma } from "../lib/prisma";
import { asyncHandler } from "../lib/asyncHandler";
import { persistDataUrl } from "../lib/mediaStorage";
import { hashPassword, verifyPassword } from "../lib/auth";

export const userRouter = Router();

const HANDLE_RE = /^[a-z0-9_]{3,24}$/;

// Every row's `prTableExerciseIds`/`cardExerciseIds` are raw JSON strings in
// the DB — parse them here once so every caller (GET and the PATCH echo)
// gets a real array back, same convention as Exercise.muscleGroups elsewhere.
function toDto<T extends { prTableExerciseIds: string | null; cardExerciseIds: string | null; passwordHash?: string | null }>(
  user: T
) {
  const { passwordHash: _passwordHash, ...rest } = user;
  return {
    ...rest,
    prTableExerciseIds: user.prTableExerciseIds ? (JSON.parse(user.prTableExerciseIds) as string[]) : null,
    cardExerciseIds: user.cardExerciseIds ? (JSON.parse(user.cardExerciseIds) as string[]) : null,
  };
}

// GET /api/user — the current (single, local) user's account + parameters
userRouter.get(
  "/",
  asyncHandler(async (req, res) => {
    res.json(toDto(req.user!));
  })
);

// PATCH /api/user — update profile fields and/or parameters
userRouter.patch(
  "/",
  asyncHandler(async (req, res) => {
    const user = req.user!;
    const {
      name,
      age,
      bio,
      sex,
      birthday,
      heightCm,
      pictureUrl,
      unit,
      distanceUnit,
      lengthUnit,
      language,
      weeklyGoal,
      prTableExerciseIds,
      cardExerciseIds,
      cardBackground,
      cardColor,
      handle,
      visibility,
      email,
      experienceLevel,
      hideDailyTip,
    } = req.body as {
      email?: string;
      name?: string | null;
      age?: number | null;
      bio?: string | null;
      sex?: string | null;
      birthday?: string | null;
      heightCm?: number | null;
      pictureUrl?: string | null;
      unit?: string;
      distanceUnit?: string;
      lengthUnit?: string;
      language?: string;
      // Target workouts/week for the Progress-tab ring — cross-device like
      // the other Parameters fields, so it survives a cleared cache/new device.
      weeklyGoal?: number;
      handle?: string;
      // "public" exposes everything (incl. photos) to anyone; "private"
      // requires an accepted follow — see lib/visibility.ts.
      visibility?: "public" | "private";
      // Which exercises show in the Profile page's PR table, and in what
      // order — a cross-device preference, so it lives on the user row
      // instead of localStorage (which silently diverged per-browser).
      prTableExerciseIds?: string[] | null;
      // Same idea for the UserCard's "Best 1RMs" podium — null means fall
      // back to the client's automatic top-3-by-actual-1RM.
      cardExerciseIds?: string[] | null;
      // id into the client's CARD_BACKGROUNDS registry (avatar frame); null = no frame.
      cardBackground?: string | null;
      // id into the client's CARD_COLORS registry (card accent color); null = default neon.
      cardColor?: string | null;
      // Self-set — drives which program-builder flow Workout shows (beginner
      // gets fixed templates, intermediate/advanced get the data-driven
      // generator). Not a privilege, so no admin gate like isPremium has.
      experienceLevel?: "beginner" | "intermediate" | "advanced";
      // Home's daily-tip card dismissed by the user — see schema comment.
      hideDailyTip?: boolean;
    };

    if (experienceLevel !== undefined && !["beginner", "intermediate", "advanced"].includes(experienceLevel)) {
      return res.status(400).json({ error: "experienceLevel must be \"beginner\", \"intermediate\" or \"advanced\"" });
    }

    if (weeklyGoal !== undefined && (!Number.isInteger(weeklyGoal) || weeklyGoal < 1 || weeklyGoal > 21)) {
      return res.status(400).json({ error: "weeklyGoal must be an integer between 1 and 21" });
    }

    if (handle !== undefined) {
      const normalized = handle.trim().toLowerCase();
      if (!HANDLE_RE.test(normalized)) {
        return res.status(400).json({ error: "Handle must be 3-24 characters: lowercase letters, numbers, underscore" });
      }
      const existing = await prisma.user.findUnique({ where: { handle: normalized } });
      if (existing && existing.id !== user.id) {
        return res.status(409).json({ error: "That handle is already taken" });
      }
    }

    let normalizedEmail: string | undefined;
    if (email !== undefined) {
      normalizedEmail = email.trim().toLowerCase();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
        return res.status(400).json({ error: "Enter a valid email address" });
      }
      const existing = await prisma.user.findUnique({ where: { email: normalizedEmail } });
      if (existing && existing.id !== user.id) {
        return res.status(409).json({ error: "An account with that email already exists" });
      }
    }

    const persistedPictureUrl = await persistDataUrl(user.id, pictureUrl);
    const updated = await prisma.user.update({
      where: { id: user.id },
      data: {
        email: normalizedEmail,
        name,
        age,
        bio,
        sex,
        birthday: birthday === undefined ? undefined : birthday ? new Date(birthday) : null,
        heightCm,
        pictureUrl: persistedPictureUrl,
        unit,
        distanceUnit,
        lengthUnit,
        language,
        weeklyGoal,
        prTableExerciseIds: prTableExerciseIds === undefined ? undefined : prTableExerciseIds ? JSON.stringify(prTableExerciseIds) : null,
        cardExerciseIds: cardExerciseIds === undefined ? undefined : cardExerciseIds ? JSON.stringify(cardExerciseIds) : null,
        cardBackground,
        cardColor,
        handle: handle === undefined ? undefined : handle.trim().toLowerCase(),
        visibility,
        experienceLevel,
        hideDailyTip,
      },
    });

    res.json(toDto(updated));
  })
);

// POST /api/user/password — change the logged-in user's password, requiring
// the current one (not just the live session) so a left-open, unlocked
// device can't have its password silently swapped out from under the owner.
userRouter.post(
  "/password",
  asyncHandler(async (req, res) => {
    const user = req.user!;
    const { currentPassword, newPassword } = req.body as { currentPassword?: string; newPassword?: string };
    if (!currentPassword || !newPassword) {
      return res.status(400).json({ error: "Current and new password are both required" });
    }
    if (newPassword.length < 8) {
      return res.status(400).json({ error: "New password must be at least 8 characters" });
    }
    const existing = await prisma.user.findUnique({ where: { id: user.id } });
    if (!existing?.passwordHash || !verifyPassword(currentPassword, existing.passwordHash)) {
      return res.status(401).json({ error: "Current password is incorrect" });
    }
    await prisma.user.update({ where: { id: user.id }, data: { passwordHash: hashPassword(newPassword) } });
    res.json({ ok: true });
  })
);

// DELETE /api/user/profile — clears profile fields (name/age/bio/sex/birthday/picture)
// without deleting the account itself (there's only one local user).
userRouter.delete(
  "/profile",
  asyncHandler(async (req, res) => {
    const user = req.user!;
    const updated = await prisma.user.update({
      where: { id: user.id },
      data: { name: null, age: null, bio: null, sex: null, birthday: null, heightCm: null, pictureUrl: null },
    });
    res.json(toDto(updated));
  })
);
