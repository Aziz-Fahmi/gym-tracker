import "dotenv/config";
import { prisma } from "../src/lib/prisma";
import { XP } from "../src/lib/rank";

// One-off: the rank/XP system (see lib/rank.ts) only started awarding XP on
// the three hooks (finish workout, finish activity, PR badge) going forward
// from the day it shipped — existing users would otherwise show as fresh
// level-1 accounts despite months of real history. This recomputes XP from
// the complete historical record and SETS user.xp to that total (not an
// increment), so it's safe to re-run any time without double-counting.
async function main() {
  const users = await prisma.user.findMany({ select: { id: true, name: true } });

  for (const user of users) {
    const [finishedWorkouts, finishedActivities, doneSets] = await Promise.all([
      prisma.workoutSession.count({ where: { userId: user.id, status: "completed" } }),
      prisma.activityLog.count({ where: { userId: user.id, status: "completed" } }),
      prisma.setLog.findMany({
        where: { isDone: true, prBadges: { not: null }, entry: { session: { userId: user.id } } },
        select: { prBadges: true },
      }),
    ]);

    const badgeCount = doneSets.reduce((sum, s) => {
      if (!s.prBadges) return sum;
      const badges: number[] = JSON.parse(s.prBadges);
      return sum + badges.length;
    }, 0);

    const xp = finishedWorkouts * XP.finishWorkout + finishedActivities * XP.finishActivity + badgeCount * XP.prBadge;

    await prisma.user.update({ where: { id: user.id }, data: { xp } });
    console.log(
      `${user.name ?? user.id}: ${finishedWorkouts} workouts + ${finishedActivities} activities + ${badgeCount} PR badges -> ${xp} XP`
    );
  }
}

main()
  .then(() => prisma.$disconnect())
  .catch(async (e) => {
    console.error(e);
    await prisma.$disconnect();
    process.exit(1);
  });
