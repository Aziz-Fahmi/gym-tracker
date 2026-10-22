import { ComponentType } from "react";
import { Crown, Fire, IconProps, Leaf, Lightning, Medal, Skull, Trophy } from "@phosphor-icons/react";
import { StrengthTier } from "../api";

export const TIER_LABEL: Record<StrengthTier, string> = {
  untrained: "Untrained",
  beginner: "Beginner",
  novice: "Novice",
  intermediate: "Intermediate",
  advanced: "Advanced",
  elite: "Elite",
  pro: "Pro",
  freak: "Freak",
};

// Short form for table headers — full labels don't fit 7-8 columns on a
// phone-width sheet.
export const TIER_SHORT: Record<StrengthTier, string> = {
  untrained: "—",
  beginner: "Beg",
  novice: "Nov",
  intermediate: "Int",
  advanced: "Adv",
  elite: "Elite",
  pro: "Pro",
  freak: "Freak",
};

// Cool → warm as tier rises, ending past the app's own neon accent into
// hotter oranges/reds for the two tiers above Elite — keeps escalating
// rather than flattening out once it hits the brand color.
export const TIER_COLOR: Record<StrengthTier, string> = {
  untrained: "var(--color-neutral-500)",
  beginner: "var(--color-neutral-300)",
  novice: "#60a5fa",
  intermediate: "#4ade80",
  advanced: "#c084fc",
  elite: "var(--neon)",
  pro: "#fb923c",
  freak: "#f87171",
};

// One icon per earned tier, escalating in the same spirit as the XP level
// badges — "untrained" has no icon (nothing earned yet).
export const TIER_ICON: Partial<Record<StrengthTier, ComponentType<IconProps>>> = {
  beginner: Leaf,
  novice: Fire,
  intermediate: Lightning,
  advanced: Medal,
  elite: Trophy,
  pro: Crown,
  freak: Skull,
};
