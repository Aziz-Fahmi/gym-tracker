import { useEffect, useState } from "react";
import { CaretDown } from "@phosphor-icons/react";

export function Collapsible({
  title,
  icon,
  defaultOpen = false,
  peek,
  peekHeight = 72,
  fadeBg = "var(--color-bg)",
  lazyMount = false,
  instant = false,
  unmountOnClose = false,
  onOpen,
  onClose,
  children,
}: {
  title: React.ReactNode;
  icon?: React.ReactNode;
  defaultOpen?: boolean;
  // By default `children` stay mounted (just visually hidden) even while
  // collapsed, so the height-animation trick below has something to measure
  // the instant it opens. Fine for cheap content (a chart, a table) — not
  // for something like a photo gallery, where that means every image in it
  // is downloaded/decoded before the section is ever opened, janking up the
  // rest of the page in the process. `lazyMount` defers mounting `children`
  // until the first time it's actually opened (an explicit `peek` is
  // required alongside it, since the collapsed fallback peek also reads
  // from `children`).
  lazyMount?: boolean;
  // Custom preview shown while collapsed — e.g. "last bodyweight: 82kg (Sep
  // 20)" or a compact current-week strip instead of a blank month calendar.
  // Falls back to a clipped, faded peek of `children` itself when omitted, so
  // every collapsed section shows a hint of what's inside instead of
  // disappearing completely.
  peek?: React.ReactNode;
  peekHeight?: number;
  // The fallback peek's bottom gradient fades to this color — it needs to
  // match whatever this Collapsible is actually sitting on. Defaulting to the
  // page background looks like a visible seam/line when a Collapsible is
  // nested inside a `var(--color-surface)` card (e.g. DataSettings' per-
  // dataset "Customize columns" panel): the gradient fades to the wrong
  // color and cuts across the content instead of blending into the card.
  fadeBg?: string;
  // `grid-template-rows: 0fr -> 1fr` animates by re-running layout on the
  // whole subtree every single frame for the duration of the transition —
  // cheap for a chart or a table, but for a subtree with dozens of images
  // (Gallery) or dozens of individually-styled cells with gradients/shadows
  // (Calendar), that's a full layout+paint pass ~60 times over ~400ms. No
  // amount of React memoization fixes this — it's the browser re-laying-out
  // content that never changed, purely because the animation is a layout
  // property. `instant` skips the transition for the open/close step itself
  // (still mounts lazily, still crossfades the peek via opacity which IS
  // compositor-only and cheap) so heavy sections snap open instead of
  // animating their height.
  instant?: boolean;
  // Even with `lazyMount`, children normally stay mounted forever once first
  // opened — fine when `children` is otherwise inert while collapsed. But if
  // `children`'s own props keep changing from elsewhere on the page (Gallery
  // reads the same rangeStart/rangeEnd that Calendar writes on every tap),
  // "inert" isn't true: a memoized child still has to re-run its own
  // useMemo/recompute whenever those props actually change, even while
  // sitting collapsed and invisible. `unmountOnClose` tears children down on
  // every close instead of leaving them mounted, so that cost only exists
  // while the section is actually open and visible.
  unmountOnClose?: boolean;
  // Fired every time this section goes from collapsed to expanded (tapping
  // the header or the peek) — not on mount even if `defaultOpen`. Lets a
  // caller scroll the section into view without this component needing to
  // know anything about scrolling itself.
  onOpen?: () => void;
  // Fired on the reverse transition (tapping the header while open) — for a
  // caller that needs to know the section is no longer visible, e.g. to hide
  // a floating action tied to its content.
  onClose?: () => void;
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState(defaultOpen);
  const [hasOpened, setHasOpened] = useState(defaultOpen);
  // In `instant` mode the height itself snaps with no transition (see below),
  // which was the fix for the lag — but with zero animation at all it reads
  // as a jarring pop instead of an "opening" section. `revealed` drives a
  // separate opacity/translateY fade on the content itself: opacity and
  // transform are compositor-only properties, so animating THEM (unlike
  // grid-template-rows) never triggers layout/paint on the subtree — the
  // fade is visually smooth without reintroducing the per-frame relayout
  // cost that animating height caused. Starts false and flips true one frame
  // after `open` so there's an actual opacity transition to run instead of
  // mounting pre-revealed.
  const [revealed, setRevealed] = useState(instant ? false : true);
  useEffect(() => {
    if (!instant) return;
    if (open) {
      const id = requestAnimationFrame(() => requestAnimationFrame(() => setRevealed(true)));
      return () => cancelAnimationFrame(id);
    }
    setRevealed(false);
  }, [instant, open]);
  // A CSS grid-rows trick (0fr <-> 1fr) animates to the content's natural
  // height without ever having to measure it in JS — the peek sits absolutely
  // on top and crossfades out as the real content grows in underneath it.
  // The previous version just swapped `open ? children : peek` outright, with
  // no transition at all, so expanding a section looked instantaneous.
  //
  // With `lazyMount`, the very first open can't just flip `open` straight
  // away: mounting `children` and starting the grid-rows transition in the
  // same tick means the "1fr" target height gets measured off a subtree
  // that's still rendering in (images decoding, an async fetch not back
  // yet), so the row keeps growing/resizing mid-animation instead of
  // settling once — the transition itself isn't slow, but it LOOKS slow
  // because the target it's animating toward keeps moving. Mounting one
  // frame ahead (while still visually collapsed, grid-rows still at 0fr)
  // lets that initial layout settle first, so the actual open animation
  // starts from a stable, already-measured height like every other section.
  function handleOpen() {
    onOpen?.();
    if (lazyMount && !hasOpened) {
      if (instant) {
        // No transition to desync from — mount and open in the same tick.
        setHasOpened(true);
        setOpen(true);
      } else {
        setHasOpened(true);
        requestAnimationFrame(() => requestAnimationFrame(() => setOpen(true)));
      }
    } else {
      setOpen(true);
    }
  }
  return (
    <div className="mb-6">
      <button
        onClick={() => {
          if (open) {
            setOpen(false);
            onClose?.();
          } else {
            handleOpen();
          }
        }}
        className="w-full flex items-center justify-between text-[15px] font-semibold mb-2"
        style={{ color: "var(--color-text)" }}
      >
        <span className="flex items-center gap-1.5">
          {icon}
          {title}
        </span>
        <CaretDown size={14} color="var(--color-neutral-500)" style={{ transform: open ? "rotate(180deg)" : undefined, transition: "transform .2s" }} />
      </button>
      <div className="relative">
        <div style={{ display: "grid", gridTemplateRows: open ? "1fr" : "0fr", transition: instant ? "none" : "grid-template-rows .4s cubic-bezier(.2,.8,.2,1)" }}>
          <div style={{ overflow: "hidden" }}>
            <div
              style={
                instant
                  ? { opacity: revealed ? 1 : 0, transform: revealed ? "translateY(0)" : "translateY(-6px)", transition: "opacity .15s ease, transform .15s ease" }
                  : undefined
              }
            >
              {(!lazyMount || (unmountOnClose ? open : hasOpened)) ? children : null}
            </div>
          </div>
        </div>
        <div
          role="button"
          tabIndex={0}
          onClick={handleOpen}
          className="cursor-pointer"
          style={{
            position: open ? "absolute" : "static",
            inset: open ? 0 : undefined,
            top: open ? 0 : undefined,
            opacity: open ? 0 : 1,
            pointerEvents: open ? "none" : "auto",
            transition: "opacity .25s",
          }}
        >
          {peek !== undefined ? (
            peek
          ) : (
            <div className="relative overflow-hidden rounded-[20px]" style={{ maxHeight: peekHeight }}>
              <div aria-hidden className="pointer-events-none">
                {children}
              </div>
              <div
                className="absolute inset-x-0 bottom-0 h-8"
                style={{ background: `linear-gradient(to top, ${fadeBg}, transparent)` }}
              />
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
