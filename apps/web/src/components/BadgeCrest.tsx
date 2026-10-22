import { ComponentType } from "react";
import { Crown, Diamond, Fire, Flag, IconProps, Leaf, Lightning, Medal, ShieldCheck, Skull, Sparkle, Star, Trophy } from "@phosphor-icons/react";

// Keyed by LevelBadge.icon from the backend (lib/rank.ts's LEVEL_BADGES) —
// a lookup table rather than dynamic import, since the whole icon set is
// small and known ahead of time.
const BADGE_ICONS: Record<string, ComponentType<IconProps>> = {
  Leaf,
  Fire,
  Lightning,
  ShieldCheck,
  Medal,
  Flag,
  Trophy,
  Crown,
  Diamond,
  Skull,
  Star,
  Sparkle,
};

// A shield/crest shape via clip-path, filled with the tier's own two-stop
// gradient and a matching glow — the same visual language as a League of
// Legends ranked-tier crest (Iron -> Challenger), reused at both list-row
// size (LevelLadderSheet) and header size (RankCard).
export function BadgeCrest({ gradientFrom, gradientTo, icon, size = 34 }: { gradientFrom: string; gradientTo: string; icon: string; size?: number }) {
  const Icon = BADGE_ICONS[icon] ?? Sparkle;
  return (
    <div
      className="shrink-0 flex items-center justify-center"
      style={{
        width: size,
        height: size,
        background: `linear-gradient(155deg, ${gradientTo} 0%, ${gradientFrom} 100%)`,
        clipPath: "polygon(50% 0%, 95% 18%, 100% 55%, 50% 100%, 0% 55%, 5% 18%)",
        filter: `drop-shadow(0 0 5px ${gradientTo}99)`,
      }}
    >
      <Icon size={Math.round(size * 0.46)} weight="fill" color="#0a0a0a" style={{ opacity: 0.85 }} />
    </div>
  );
}
