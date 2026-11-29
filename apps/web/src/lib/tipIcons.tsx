import { Barbell, Brain, Drop, Fire, ForkKnife, Heartbeat, Moon, PersonSimpleTaiChi, Repeat, Target, TrendUp, type Icon } from "@phosphor-icons/react";

// Named icon set a tip category can use — keyed by a stable string stored on
// TipCategory.icon, not the component itself, so it survives round-tripping
// through the API/DB. Same convention as activityIcons.ts's
// ACTIVITY_ICON_LIBRARY. Admins pick a key from TIP_ICON_KEYS when creating/
// editing a category.
export const TIP_ICON_LIBRARY: Record<string, Icon> = {
  ForkKnife,
  Drop,
  Moon,
  Brain,
  Fire,
  PersonSimpleTaiChi,
  Barbell,
  Heartbeat,
  Repeat,
  TrendUp,
  Target,
};

export const TIP_ICON_KEYS = Object.keys(TIP_ICON_LIBRARY);

export function getTipIcon(iconKey: string): Icon {
  return TIP_ICON_LIBRARY[iconKey] ?? ForkKnife;
}
