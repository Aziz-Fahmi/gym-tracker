// One-off, Phase 4: rewrites every base64 data-URL column to a file on disk
// under media/uploads/<userId>/ and updates the row to store the path
// instead. Safe to re-run — persistDataUrl() passes through anything that
// isn't a data: URL unchanged, so already-migrated rows are no-ops.
import "dotenv/config";
import { PrismaClient } from "@prisma/client";
import { persistDataUrl } from "../src/lib/mediaStorage";

const prisma = new PrismaClient();

async function main() {
  let migrated = 0;

  const users = await prisma.user.findMany({ where: { pictureUrl: { startsWith: "data:" } } });
  for (const u of users) {
    const pictureUrl = persistDataUrl(u.id, u.pictureUrl);
    await prisma.user.update({ where: { id: u.id }, data: { pictureUrl } });
    migrated++;
  }
  console.log(`User.pictureUrl: ${users.length} migrated`);

  const sessions = await prisma.workoutSession.findMany({ where: { mediaUrl: { startsWith: "data:" } } });
  for (const s of sessions) {
    const mediaUrl = persistDataUrl(s.userId, s.mediaUrl);
    await prisma.workoutSession.update({ where: { id: s.id }, data: { mediaUrl } });
    migrated++;
  }
  console.log(`WorkoutSession.mediaUrl: ${sessions.length} migrated`);

  const bodyMetrics = await prisma.bodyMetricLog.findMany({ where: { imageUrl: { startsWith: "data:" } } });
  for (const b of bodyMetrics) {
    const imageUrl = persistDataUrl(b.userId, b.imageUrl);
    await prisma.bodyMetricLog.update({ where: { id: b.id }, data: { imageUrl } });
    migrated++;
  }
  console.log(`BodyMetricLog.imageUrl: ${bodyMetrics.length} migrated`);

  // Activity rows aren't always tied to a single user (shared library
  // entries can have createdById: null) — bucket those under "shared".
  const activities = await prisma.activity.findMany({
    where: { OR: [{ imageUrl: { startsWith: "data:" } }, { imageUrls: { contains: "data:" } }] },
  });
  for (const a of activities) {
    const bucket = a.createdById ?? "shared";
    const urls: string[] | null = a.imageUrls ? JSON.parse(a.imageUrls) : null;
    const persistedUrls = urls?.map((u) => persistDataUrl(bucket, u) as string) ?? null;
    const imageUrl = persistedUrls?.length ? persistedUrls[0] : persistDataUrl(bucket, a.imageUrl);
    await prisma.activity.update({
      where: { id: a.id },
      data: { imageUrl, imageUrls: persistedUrls ? JSON.stringify(persistedUrls) : a.imageUrls },
    });
    migrated++;
  }
  console.log(`Activity.imageUrl(s): ${activities.length} migrated`);

  const activityLogs = await prisma.activityLog.findMany({ where: { media: { contains: "data:" } } });
  for (const log of activityLogs) {
    const items: Array<{ url: string; type: string }> = log.media ? JSON.parse(log.media) : [];
    const persisted = items.map((m) => ({ ...m, url: persistDataUrl(log.userId, m.url) as string }));
    await prisma.activityLog.update({ where: { id: log.id }, data: { media: JSON.stringify(persisted) } });
    migrated++;
  }
  console.log(`ActivityLog.media: ${activityLogs.length} migrated`);

  console.log(`Done. ${migrated} rows touched.`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
