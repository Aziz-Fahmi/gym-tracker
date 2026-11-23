import "dotenv/config";
import { prisma } from "../src/lib/prisma";

// One-off: the admin week-completion notification feature didn't exist yet
// when user BOK's Week 1 (Bodybuilding Split) actually finished, and his
// Day 4 session was manually date-corrected (see the Week 2-vs-Week 1 fix)
// rather than completed through the app, so the normal PATCH /sessions/:id
// hook never ran for it either. Backfills the one notification that would
// have fired had the feature + fix both existed at the time.
async function main() {
  const userId = "cmv0ouyp10002aqexz7i2ml2t"; // BOK
  const programId = "cmwdv0m8j0001al6b1htau7zz"; // his Bodybuilding Split
  const sessionId = "db72488e-33d1-457d-8b31-3e47baf5f7d8"; // the Day 4 session

  const admins = await prisma.user.findMany({ where: { isAdmin: true, id: { not: userId } }, select: { id: true, email: true } });
  console.log("admins:", JSON.stringify(admins));

  const created = await prisma.notification.createMany({
    data: admins.map((admin) => ({
      recipientId: admin.id,
      actorId: userId,
      type: "bodybuildingWeekCompleted",
      sessionId,
      bodybuildingProgramId: programId,
      powerSplitWeekNumber: 1,
    })),
  });
  console.log("created:", JSON.stringify(created));
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
