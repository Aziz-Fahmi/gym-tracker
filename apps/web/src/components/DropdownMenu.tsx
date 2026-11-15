import { CSSProperties, ReactNode, useState } from "react";
import { createPortal } from "react-dom";
import { DotsThreeVertical } from "@phosphor-icons/react";

export interface MenuItem {
  label: string;
  onSelect: () => void;
  danger?: boolean;
  icon: ReactNode;
}

// A bottom sheet, not a floating popover — matches the design handoff's
// generic "sheet" pattern (Gym Tracker App.dc.html ~L671-677), reused for
// every overflow menu in the app.
export function DropdownMenu({
  items,
  trigger,
  triggerClassName,
  triggerStyle,
}: {
  items: MenuItem[];
  // Lets callers other than a row overflow menu (e.g. a card-level "+ Add"
  // button) reuse this same bottom-sheet item list with their own trigger
  // visual, instead of the default small circular dots button.
  trigger?: ReactNode;
  triggerClassName?: string;
  triggerStyle?: CSSProperties;
}) {
  const [open, setOpen] = useState(false);

  return (
    <>
      <button
        onClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
          setOpen(true);
        }}
        className={triggerClassName ?? "w-7 h-7 flex items-center justify-center rounded-full"}
        style={triggerStyle ?? { color: "var(--color-neutral-400)" }}
        aria-label="More actions"
      >
        {trigger ?? <DotsThreeVertical size={18} weight="bold" />}
      </button>
      {open &&
        createPortal(
          // Portaled to <body> — this menu is nested inside cards/rows that
          // use `active:scale-*` tap animations, and a `transform` on any
          // ancestor (even a transient `:active` one) turns it into the
          // containing block for `position: fixed` descendants, which would
          // otherwise squeeze this sheet into that small ancestor's box
          // instead of covering the viewport.
          <div
            className="fixed inset-0 z-50 flex items-end animate-gt-fade"
            style={{ background: "rgba(0,0,0,.6)" }}
            onClick={(e) => {
              e.preventDefault();
              e.stopPropagation();
              setOpen(false);
            }}
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-lg mx-auto flex flex-col gap-0.5 p-2 pb-4 animate-gt-sheet"
              style={{ background: "var(--color-surface)", borderRadius: "24px 24px 0 0" }}
            >
              <div className="w-9 h-1 rounded-full mx-auto mb-1.5" style={{ background: "var(--color-neutral-700)" }} />
              {items.map((item) => (
                <button
                  key={item.label}
                  onClick={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    setOpen(false);
                    item.onSelect();
                  }}
                  className="flex items-center gap-2.5 text-left px-3.5 py-3 rounded-2xl text-[15px]"
                  style={{ color: item.danger ? "var(--danger)" : "var(--color-text)" }}
                >
                  <span className="shrink-0 flex items-center justify-center w-[18px] h-[18px]">{item.icon}</span>
                  {item.label}
                </button>
              ))}
            </div>
          </div>,
          document.body
        )}
    </>
  );
}
