const NEW_WINDOW_MS = 48 * 60 * 60 * 1000;

// Generic "this was created recently" pill — reusable anywhere a list shows
// rows with a createdAt (routines, custom exercises/activities, ...).
// Renders nothing once the item ages past the window, so callers can render
// it unconditionally without their own date-math.
export function NewBadge({ createdAt }: { createdAt: string }) {
  if (Date.now() - new Date(createdAt).getTime() > NEW_WINDOW_MS) return null;
  return (
    <span
      className="inline-flex items-center text-[10px] font-bold uppercase tracking-[0.04em] px-1.5 py-0.5 rounded-full shrink-0"
      style={{ background: "var(--color-accent-900)", color: "var(--color-accent-200)" }}
    >
      New
    </span>
  );
}
