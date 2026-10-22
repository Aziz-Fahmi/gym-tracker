import { useState } from "react";
import { Moon, Sun } from "@phosphor-icons/react";
import { BackButton } from "../components/BackButton";
import { getTheme, setTheme, Theme } from "../lib/theme";
import { useT } from "../i18n/I18nContext";

export default function ThemeSettings() {
  const { t } = useT();
  const [theme, setThemeState] = useState<Theme>(getTheme());

  const OPTIONS: Array<{ value: Theme; label: string; desc: string; icon: typeof Moon }> = [
    { value: "dark", label: t("theme.darkLabel"), desc: t("theme.darkDesc"), icon: Moon },
    { value: "light", label: t("theme.lightLabel"), desc: t("theme.lightDesc"), icon: Sun },
  ];

  function choose(value: Theme) {
    setTheme(value);
    setThemeState(value);
  }

  return (
    <div className="min-h-screen px-4 pb-10 max-w-lg mx-auto flex flex-col gap-4" style={{ background: "var(--color-bg)", color: "var(--color-text)" }}>
      <div className="flex items-center gap-3 pt-3">
        <BackButton variant="plain" />
        <div className="text-2xl font-semibold" style={{ fontFamily: "var(--font-display)" }}>
          {t("theme.title")}
        </div>
      </div>

      <div className="flex flex-col gap-2">
        {OPTIONS.map((opt) => {
          const selected = theme === opt.value;
          return (
            <button
              key={opt.value}
              onClick={() => choose(opt.value)}
              className="flex items-center gap-3.5 px-4 py-[18px] rounded-[20px] text-left"
              style={{ border: selected ? "1px solid var(--color-accent)" : "1px solid transparent", background: selected ? "color-mix(in oklab, var(--neon) 10%, var(--color-surface))" : "var(--color-surface)" }}
            >
              <opt.icon size={24} color="var(--color-accent)" />
              <div className="flex-1 flex flex-col gap-0.5">
                <span className="text-base font-semibold">{opt.label}</span>
                <span className="text-[13px]" style={{ color: "var(--color-neutral-500)" }}>
                  {opt.desc}
                </span>
              </div>
              {selected && (
                <span className="text-[11px] font-semibold px-2.5 py-0.5 rounded-full" style={{ background: "var(--neon)", color: "#0a0a0a" }}>
                  {t("theme.selected")}
                </span>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
}
