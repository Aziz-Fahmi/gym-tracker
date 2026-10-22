import { useEffect, useState } from "react";
import { Image as ImageIcon } from "@phosphor-icons/react";

// Drop a file named `<slug>.{jpg,png,svg}` into apps/web/public/exercise-images/
// and it will automatically show for any exercise/activity of that name — no
// code changes needed. Priority: an uploaded `imageUrl` (set via the Edit
// form) → `thumbPath` (locally-served hasaneyldrm/exercises-dataset
// thumbnail) → a `demoImageUrl` synced from ExerciseDB → the static-file
// convention → a diagonal-stripe placeholder (Nocturne's "no photo yet" motif).
function slugify(name: string) {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

const STATIC_EXTENSIONS = ["jpg", "png", "svg"];

export function EntityImage({
  name,
  imageUrl,
  thumbPath,
  demoImageUrl,
}: {
  name: string;
  imageUrl?: string | null;
  thumbPath?: string | null;
  demoImageUrl?: string | null;
}) {
  const primary = imageUrl || thumbPath || demoImageUrl || null;
  const [src, setSrc] = useState(primary || `/exercise-images/${slugify(name)}.${STATIC_EXTENSIONS[0]}`);
  const [triedCount, setTriedCount] = useState(0);
  const [failed, setFailed] = useState(false);

  // `src`/`failed` above only seed from `primary` on first mount — if the
  // same row/list keeps its component instance across a refetch (e.g. the
  // exercise import populating `thumbPath` on a row that previously had no
  // picture at all), React won't remount it, so without this the old
  // (blank/placeholder) state would stick even though a real image is now
  // available. Re-sync whenever the resolved image actually changes.
  useEffect(() => {
    setSrc(primary || `/exercise-images/${slugify(name)}.${STATIC_EXTENSIONS[0]}`);
    setTriedCount(0);
    setFailed(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [primary, name]);

  if (failed) {
    return (
      <div
        className="w-full aspect-square rounded-xl flex items-center justify-center"
        style={{
          backgroundImage: "repeating-linear-gradient(135deg, var(--color-neutral-900) 0 7px, var(--color-neutral-800) 7px 8px)",
        }}
      >
        <ImageIcon size={20} weight="duotone" color="var(--color-neutral-600)" />
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={name}
      loading="lazy"
      className="w-full aspect-square rounded-xl object-contain"
      style={{ background: "var(--color-neutral-900)" }}
      onError={() => {
        if (primary) {
          setFailed(true);
          return;
        }
        const next = triedCount + 1;
        if (next < STATIC_EXTENSIONS.length) {
          setTriedCount(next);
          setSrc(`/exercise-images/${slugify(name)}.${STATIC_EXTENSIONS[next]}`);
        } else {
          setFailed(true);
        }
      }}
    />
  );
}
