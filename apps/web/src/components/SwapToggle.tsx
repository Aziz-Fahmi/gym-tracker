// Shared segmented toggle — same bordered-pill style as the photo gallery's
// before/after picker chips (ProgressPhotoCompare.tsx), reused wherever the
// app needs a simple "swap between two views" control (e.g. MuscleRecovery's
// front/back body diagram) instead of each feature inventing its own look.
export function SwapToggle<T extends string>({ value, options, labels, onChange }: { value: T; options: readonly T[]; labels: Record<T, string>; onChange: (v: T) => void }) {
  return (
    <div className="flex justify-center gap-2">
      {options.map((opt) => {
        const on = opt === value;
        return (
          <button
            key={opt}
            onClick={() => onChange(opt)}
            className="h-8 px-4 rounded-full text-[13px] font-semibold"
            style={{
              border: `1px solid ${on ? "var(--neon)" : "var(--color-neutral-700)"}`,
              background: on ? "var(--neon)" : "transparent",
              color: on ? "#0a0a0a" : "var(--color-text)",
            }}
          >
            {labels[opt]}
          </button>
        );
      })}
    </div>
  );
}
