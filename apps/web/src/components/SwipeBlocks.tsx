import { useRef, useState, type ReactNode } from "react";

function chunk<T>(items: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

// Pages a list into fixed-size blocks and swipes between whole blocks (not
// individual items) — same live-drag-then-snap mechanic as FeedSection's
// FeedMediaCarousel, just at block granularity. Used by Progress's Top
// Movers and Recent PRs lists, which can run well past what's worth showing
// on screen at once.
export function SwipeBlocks<T>({
  items,
  blockSize = 5,
  renderItem,
}: {
  items: T[];
  blockSize?: number;
  renderItem: (item: T, index: number) => ReactNode;
}) {
  const pages = chunk(items, blockSize);
  const [index, setIndex] = useState(0);
  const [dragPx, setDragPx] = useState(0);
  const [dragging, setDragging] = useState(false);
  const touchStartX = useRef<number | null>(null);
  const touchStartTime = useRef(0);
  const trackRef = useRef<HTMLDivElement>(null);

  function handleTouchStart(e: React.TouchEvent) {
    touchStartX.current = e.touches[0].clientX;
    touchStartTime.current = Date.now();
    setDragging(true);
  }
  function handleTouchMove(e: React.TouchEvent) {
    if (touchStartX.current == null) return;
    setDragPx(e.touches[0].clientX - touchStartX.current);
  }
  function handleTouchEnd(e: React.TouchEvent) {
    const start = touchStartX.current;
    const elapsedMs = Math.max(1, Date.now() - touchStartTime.current);
    touchStartX.current = null;
    setDragging(false);
    setDragPx(0);
    if (start == null) return;
    const dx = e.changedTouches[0].clientX - start;
    const width = trackRef.current?.clientWidth ?? 300;
    const velocity = Math.abs(dx) / elapsedMs; // px/ms
    // A fast flick (high velocity) advances the page even on a short drag —
    // only a slow drag needs to cross the old, much larger distance
    // threshold. Without this a quick flick that barely moved the finger did
    // nothing, which read as "swiping doesn't work" even though it did.
    const isQuickFlick = velocity > 0.5 && Math.abs(dx) > 24;
    const isLongDrag = Math.abs(dx) > width * 0.18;
    if (isQuickFlick || isLongDrag) setIndex((i) => Math.min(pages.length - 1, Math.max(0, i + (dx < 0 ? 1 : -1))));
  }

  if (pages.length === 0) return null;

  return (
    <div className="flex flex-col gap-2">
      <div className="overflow-hidden" data-swipe-exempt onTouchStart={handleTouchStart} onTouchMove={handleTouchMove} onTouchEnd={handleTouchEnd}>
        <div
          ref={trackRef}
          className="flex items-start"
          style={{
            width: `${pages.length * 100}%`,
            transform: `translateX(calc(${(-index * 100) / pages.length}% + ${dragPx}px))`,
            transition: dragging ? "none" : "transform 0.3s cubic-bezier(0.2, 0.8, 0.2, 1)",
          }}
        >
          {pages.map((page, pi) => (
            <div key={pi} className="shrink-0 flex flex-col gap-2" style={{ width: `${100 / pages.length}%` }}>
              {page.map((item, i) => renderItem(item, pi * blockSize + i))}
            </div>
          ))}
        </div>
      </div>
      {pages.length > 1 && (
        <div className="flex items-center justify-center gap-1.5">
          {pages.map((_, i) => (
            <span
              key={i}
              className="h-1.5 rounded-full"
              style={{ width: i === index ? 18 : 6, background: i === index ? "var(--color-accent)" : "var(--color-neutral-700)", transition: "width .25s, background .25s" }}
            />
          ))}
        </div>
      )}
    </div>
  );
}
