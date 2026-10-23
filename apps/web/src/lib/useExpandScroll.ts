import { useRef } from "react";

// Scrolls a section's container into the middle of the viewport once it's
// expanded, instead of leaving the user to find it after the page content
// below it grows. A short delay gives the expand transition (grid-rows or
// opacity, depending on the caller) a moment to start before scrollIntoView
// computes its target — calling it on the same tick as the state flip would
// often target the still-collapsed layout.
export function useExpandScroll<T extends HTMLElement = HTMLDivElement>() {
  const ref = useRef<T>(null);
  function scrollIntoView() {
    setTimeout(() => {
      ref.current?.scrollIntoView({ behavior: "smooth", block: "center" });
    }, 80);
  }
  return { ref, scrollIntoView };
}
