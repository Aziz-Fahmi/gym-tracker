// Generic on/off row (label + pill switch) — shared by every settings-style
// list in the app (Power Split's display options in both Day view and
// Sheet view, and anywhere else a flat list of toggles is needed) so the
// same row and switch always look and behave identically.
export function ToggleSwitch({ on }: { on: boolean }) {
  return (
    <span className="shrink-0 w-10 h-6 rounded-full relative transition-colors" style={{ background: on ? "var(--neon)" : "var(--color-neutral-700)" }}>
      <span className="absolute top-0.5 w-5 h-5 rounded-full bg-white transition-transform" style={{ transform: on ? "translateX(18px)" : "translateX(2px)" }} />
    </span>
  );
}

export function ToggleRow({ label, on, onClick, last }: { label: string; on: boolean; onClick: () => void; last?: boolean }) {
  return (
    <button
      onClick={onClick}
      className="flex items-center justify-between px-3.5 py-2.5 text-left"
      style={{ borderBottom: last ? undefined : "1px solid var(--color-neutral-800)" }}
    >
      <span className="text-[13px] font-medium">{label}</span>
      <ToggleSwitch on={on} />
    </button>
  );
}
