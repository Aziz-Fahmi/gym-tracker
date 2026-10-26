import { useEffect, useRef } from "react";
import { useLocation, useNavigate } from "react-router-dom";

// Mirrors Nav.tsx's on-screen left-to-right tab order exactly.
const TAB_ORDER = ["/", "/workout", "/progress", "/profile"];
const THRESHOLD = 70;
const ANIM_MS = 180;

// Swipe left/right to move between the 4 main bottom-nav tabs (Home <->
// Workout <-> Progress <-> Profile), dragging the whole page with the
// finger (like FeedSection's photo carousel) instead of an instant cut.
// Deliberately scoped tight to avoid hijacking the app's many existing
// horizontal gestures:
//   - only arms on an EXACT tab route (not sub-pages like /workout/start,
//     which have their own horizontal interactions)
//   - skips while any modal/sheet is open — every one of them sets
//     document.body.style.overflow = "hidden" while mounted, see
//     feedback_modal_scroll_lock
//   - skips a touch that starts inside a native horizontally-scrollable
//     ancestor, OR inside anything marked `data-swipe-exempt` (every
//     hand-rolled swipe gesture in this app — FeedSection's photo carousel,
//     SwipeBlocks, SwipeToDelete — carries that marker specifically so this
//     listener backs off; those don't use native overflow-scroll, so the
//     scrollWidth check alone can't see them)
//   - requires a swipe that's clearly more horizontal than vertical before
//     it starts visually dragging anything
export function SwipeTabNavigator() {
  const navigate = useNavigate();
  const location = useLocation();
  const startRef = useRef<{ x: number; y: number } | null>(null);
  const draggingRef = useRef(false);
  const locationRef = useRef(location);
  locationRef.current = location;

  useEffect(() => {
    const root = document.getElementById("root");
    // Keep #root on its own compositing layer permanently instead of letting
    // the browser create/destroy that layer each time transform toggles
    // on/off below (see setTransform) — that create/destroy cycle, happening
    // right as a swipe commits and the new page mounts a fresh portaled Nav
    // (backdrop-filter, separate layer), is what caused the bottom nav to
    // visibly glitch/collapse for an instant on a committed swipe.
    if (root) root.style.willChange = "transform";

    function isExempt(target: EventTarget | null): boolean {
      let el = target instanceof Element ? target : null;
      for (let depth = 0; el && depth < 8; depth++, el = el.parentElement) {
        if (el.hasAttribute("data-swipe-exempt")) return true;
        if (el.scrollWidth > el.clientWidth + 1) {
          const overflowX = getComputedStyle(el).overflowX;
          if (overflowX === "auto" || overflowX === "scroll") return true;
        }
      }
      return false;
    }

    function setTransform(px: number, animate: boolean) {
      if (!root) return;
      root.style.transition = animate ? `transform ${ANIM_MS}ms cubic-bezier(0.2, 0.8, 0.2, 1)` : "none";
      // Always a translateX(), even at rest — never clear the property
      // entirely. Removing it would drop #root out of its own compositing
      // layer (see willChange above) until the next swipe re-creates one.
      root.style.transform = `translateX(${px}px)`;
    }

    function onTouchStart(e: TouchEvent) {
      startRef.current = null;
      draggingRef.current = false;
      if (document.body.style.overflow === "hidden") return;
      if (!TAB_ORDER.includes(locationRef.current.pathname)) return;
      if (isExempt(e.target)) return;
      const t = e.touches[0];
      startRef.current = { x: t.clientX, y: t.clientY };
    }

    function onTouchMove(e: TouchEvent) {
      const start = startRef.current;
      if (!start) return;
      const t = e.touches[0];
      const dx = t.clientX - start.x;
      const dy = t.clientY - start.y;
      if (!draggingRef.current) {
        if (Math.abs(dx) < 12 || Math.abs(dx) < Math.abs(dy) * 1.5) return;
        draggingRef.current = true;
      }
      // Once this is confirmed as a horizontal tab-swipe (not before — that
      // would also swallow normal vertical scrolling elsewhere), stop the
      // browser from ALSO treating the rest of this same gesture as a native
      // scroll/edge-swipe-back. Requires this listener to be non-passive
      // (see below); passive:true (the old setup) made this a no-op.
      e.preventDefault();
      const tabIndex = TAB_ORDER.indexOf(locationRef.current.pathname);
      // Rubber-band resistance at the first/last tab instead of a hard stop.
      const atStart = tabIndex === 0 && dx > 0;
      const atEnd = tabIndex === TAB_ORDER.length - 1 && dx < 0;
      setTransform(atStart || atEnd ? dx * 0.3 : dx, false);
    }

    function onTouchEnd(e: TouchEvent) {
      const start = startRef.current;
      const wasDragging = draggingRef.current;
      startRef.current = null;
      draggingRef.current = false;
      if (!start) return;
      if (!wasDragging) return;

      const t = e.changedTouches[0];
      const dx = t.clientX - start.x;
      const tabIndex = TAB_ORDER.indexOf(locationRef.current.pathname);
      const nextIndex = dx < 0 ? tabIndex + 1 : tabIndex - 1;
      const canMove = Math.abs(dx) >= THRESHOLD && nextIndex >= 0 && nextIndex < TAB_ORDER.length;

      if (!canMove) {
        setTransform(0, true);
        return;
      }

      setTransform(dx < 0 ? -window.innerWidth : window.innerWidth, true);
      setTimeout(() => {
        navigate(TAB_ORDER[nextIndex]);
        setTransform(0, false);
      }, ANIM_MS);
    }

    window.addEventListener("touchstart", onTouchStart, { passive: true });
    window.addEventListener("touchmove", onTouchMove, { passive: false });
    window.addEventListener("touchend", onTouchEnd, { passive: true });
    return () => {
      window.removeEventListener("touchstart", onTouchStart);
      window.removeEventListener("touchmove", onTouchMove);
      window.removeEventListener("touchend", onTouchEnd);
      if (root) {
        root.style.transition = "";
        root.style.transform = "";
      }
    };
  }, [navigate]);

  return null;
}
