import { BackButton } from "../components/BackButton";
import { Nav } from "../components/Nav";
import { ExploreSection } from "../components/ExploreSection";
import { useActiveWorkoutBar } from "../lib/useActiveWorkoutBar";
import { useT } from "../i18n/I18nContext";

// The filter+browse UI that used to sit inline at the bottom of /workout/start
// now lives on its own page, reached via the "Explore programs" pill —
// per the user's call to keep the Workout screen itself short on content.
export default function ExplorePage() {
  const { t } = useT();
  const hasFloatingBar = useActiveWorkoutBar();
  return (
    <div className={`min-h-screen ${hasFloatingBar ? "pb-[184px]" : "pb-28"} max-w-lg mx-auto flex flex-col gap-4`} style={{ background: "var(--color-bg)", color: "var(--color-text)" }}>
      <Nav />
      <div className="sticky top-0 z-20 flex items-center gap-3 px-4 pt-3 pb-2" style={{ background: "var(--color-bg)" }}>
        <BackButton variant="plain" />
        <div className="text-[28px] font-semibold" style={{ fontFamily: "var(--font-display)" }}>
          {t("explore.title")}
        </div>
      </div>
      <ExploreSection />
    </div>
  );
}
