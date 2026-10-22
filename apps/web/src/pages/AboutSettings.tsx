import { Barbell } from "@phosphor-icons/react";
import { BackButton } from "../components/BackButton";
import { useT } from "../i18n/I18nContext";

export default function AboutSettings() {
  const { t } = useT();
  return (
    <div className="min-h-screen px-4 pb-10 max-w-lg mx-auto flex flex-col gap-4" style={{ background: "var(--color-bg)", color: "var(--color-text)" }}>
      <div className="flex items-center gap-3 pt-3">
        <BackButton variant="plain" />
        <div className="text-2xl font-semibold" style={{ fontFamily: "var(--font-display)" }}>
          {t("about.title")}
        </div>
      </div>

      <div className="rounded-[20px] p-4 flex flex-col gap-3 text-sm leading-relaxed" style={{ background: "var(--color-surface)", color: "var(--color-neutral-300)" }}>
        <div className="flex items-center gap-3">
          <span className="w-12 h-12 rounded-2xl flex items-center justify-center" style={{ background: "var(--color-neutral-900)" }}>
            <Barbell size={26} weight="bold" color="var(--color-accent)" />
          </span>
          <span className="flex flex-col">
            <span className="text-lg font-semibold" style={{ fontFamily: "var(--font-display)", color: "var(--color-text)" }}>
              Gym Tracker
            </span>
            <span className="text-xs" style={{ color: "var(--color-neutral-500)" }}>
              {t("about.version")}
            </span>
          </span>
        </div>
        <p className="m-0">
          <span className="font-semibold" style={{ color: "var(--color-text)" }}>
            Gym Tracker
          </span>{" "}
          {t("about.intro")}
        </p>
        <div>
          <div className="text-xs uppercase tracking-wide mb-1" style={{ color: "var(--color-neutral-500)" }}>
            {t("about.whatItDoes")}
          </div>
          <ul className="list-disc list-inside flex flex-col gap-1">
            <li>{t("about.feature1")}</li>
            <li>{t("about.feature2")}</li>
            <li>{t("about.feature3")}</li>
            <li>{t("about.feature4")}</li>
            <li>{t("about.feature5")}</li>
          </ul>
        </div>
        <div>
          <div className="text-xs uppercase tracking-wide mb-1" style={{ color: "var(--color-neutral-500)" }}>
            {t("about.builtWith")}
          </div>
          <p className="m-0">{t("about.builtWithDesc")}</p>
        </div>
        <div>
          <div className="text-xs uppercase tracking-wide mb-1" style={{ color: "var(--color-neutral-500)" }}>
            {t("about.yourData")}
          </div>
          <p className="m-0">
            {t("about.yourDataDesc")} <span style={{ color: "var(--color-text)" }}>Settings → Read Me</span> {t("about.yourDataSuffix")}
          </p>
        </div>
        <p className="text-xs m-0" style={{ color: "var(--color-neutral-600)" }}>
          {t("about.personalProject")}
        </p>
      </div>
    </div>
  );
}
