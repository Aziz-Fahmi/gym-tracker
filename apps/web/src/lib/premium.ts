import { useEffect, useState } from "react";
import { getUser } from "../api";

export type ExperienceLevel = "beginner" | "intermediate" | "advanced";

// Same one-fetch-per-page convention as useUserUnits — gates premium-only
// UI (measurement fields, the program generator) without a global store.
export function usePremiumStatus() {
  const [isPremium, setIsPremium] = useState(false);
  const [premiumTrack, setPremiumTrack] = useState<"bodybuilding" | "powerlifting" | "both" | null>(null);
  const [experienceLevel, setExperienceLevel] = useState<ExperienceLevel>("beginner");
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    getUser()
      .then((user) => {
        setIsPremium(user.isPremium);
        setPremiumTrack(user.premiumTrack);
        setExperienceLevel(user.experienceLevel);
      })
      .catch(() => {})
      .finally(() => setLoading(false));
  }, []);

  return { isPremium, premiumTrack, experienceLevel, loading };
}
