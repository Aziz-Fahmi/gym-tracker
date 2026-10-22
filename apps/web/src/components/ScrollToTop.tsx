import { useEffect } from "react";
import { useLocation } from "react-router-dom";

// A client-side route change doesn't reset scroll the way a real page load
// does, and nothing in this app was doing it manually — every navigation
// silently kept whatever scrollY the previous page was at (e.g. tapping an
// exercise card could land on its detail page already scrolled past the gif,
// just because the library list underneath happened to be scrolled down).
// Pages that deliberately want to restore a saved position on return
// (ExerciseLibraryPage, ActiveSession, CreateRoutine, ExercisePickerPage)
// still can — their own restore effects run after this one (it's mounted
// before <Routes> in the tree, so its plain `useEffect` fires first) and
// simply scroll past this reset to the real saved offset.
export function ScrollToTop() {
  const { pathname } = useLocation();
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [pathname]);
  return null;
}
