import { useEffect, useRef } from "react";
import { useLocation, useNavigate } from "react-router-dom";

// Mirrors Nav.tsx's on-screen left-to-right tab order exactly.
const TAB_ORDER = ["/", "/workout", "/progress", "/profile"];

// Swipe left/right to move between the 4 main bottom-nav tabs (Home <->
// Workout <-> Progress <-> Profile). Deliberately scoped tight to avoid
// hijacking the app's many existing horizontal gestures (SwipeToDelete rows,
// SwipeBlocks, photo carousels, scrollable chip rows, PowerSplit's own week
// swiping):
//   - only arms on an EXACT tab route (not sub-pages like /workout/start,
//     which have their own horizontal interactions)
//   - skips while any modal/sheet is open — every one of them sets
//     document.body.style.overflow = "hidden" while mounted, see
//     feedback_modal_scroll_lock
//   - skips a touch that started inside a horizontally-scrollable ancestor
//   - requires a swipe that's clearly more horizontal than vertical
export function SwipeTabNavigator() {
  const navigate = useNavigate();
  const location = useLocation();
  const startRef = useRef<{ x: number; y: number } | null>(null);
  const locationRef = useRef(location);
  locationRef.current = location;

  useEffect(() => {
    function startsInsideHorizontalScroller(target: EventTarget | null): boolean {
      let el = target instanceof Element ? target : null;
      for (let depth = 0; el && depth < 8; depth++, el = el.parentElement) {
        if (el.scrollWidth > el.clientWidth + 1) {
          const overflowX = getComputedStyle(el).overflowX;
          if (overflowX === "auto" || overflowX === "scroll") return true;
        }
      }
      return false;
    }

    function onTouchStart(e: TouchEvent) {
      startRef.current = null;
      if (document.body.style.overflow === "hidden") return;
      if (!TAB_ORDER.includes(locationRef.current.pathname)) return;
      if (startsInsideHorizontalScroller(e.target)) return;
      const t = e.touches[0];
      startRef.current = { x: t.clientX, y: t.clientY };
    }

    function onTouchEnd(e: TouchEvent) {
      const start = startRef.current;
      startRef.current = null;
      if (!start) return;
      const t = e.changedTouches[0];
      const dx = t.clientX - start.x;
      const dy = t.clientY - start.y;
      if (Math.abs(dx) < 70 || Math.abs(dx) < Math.abs(dy) * 1.5) return;

      const tabIndex = TAB_ORDER.indexOf(locationRef.current.pathname);
      if (tabIndex === -1) return;
      const nextIndex = dx < 0 ? tabIndex + 1 : tabIndex - 1;
      if (nextIndex < 0 || nextIndex >= TAB_ORDER.length) return;
      navigate(TAB_ORDER[nextIndex]);
    }

    window.addEventListener("touchstart", onTouchStart, { passive: true });
    window.addEventListener("touchend", onTouchEnd, { passive: true });
    return () => {
      window.removeEventListener("touchstart", onTouchStart);
      window.removeEventListener("touchend", onTouchEnd);
    };
  }, [navigate]);

  return null;
}
