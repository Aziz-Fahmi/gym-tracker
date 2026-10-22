import { createContext, useContext, useMemo } from "react";
import en, { TranslationDict } from "./translations/en";
import fr from "./translations/fr";
import es from "./translations/es";

// Staged rollout (see explorePrograms-style comments elsewhere in this app
// for the pattern): only fr/es have real translation data (the exercise
// dataset only ships instructions in those two beyond English — see
// scripts/import-exercises.ts) and only some screens are translated so far.
// Every other supported language, and every untranslated string, falls back
// to English — never a blank/undefined string.
export const SUPPORTED_LANGUAGES = ["en", "fr", "es"] as const;
export type SupportedLanguage = (typeof SUPPORTED_LANGUAGES)[number];

// For passing to `toLocaleDateString`/`toLocaleTimeString` etc. instead of
// `undefined` (which uses the browser's locale, not the app's selected
// language — the actual cause of dates rendering in English regardless of
// the Parameters > Language setting).
export const LOCALE: Record<SupportedLanguage, string> = { en: "en-US", fr: "fr-FR", es: "es-ES" };

const DICTS: Record<SupportedLanguage, Partial<TranslationDict>> = { en, fr, es };

type Path<T> = T extends object
  ? { [K in keyof T]: K extends string ? (T[K] extends object ? `${K}.${Path<T[K]>}` : K) : never }[keyof T]
  : never;
export type TranslationKey = Path<TranslationDict>;

function lookup(dict: Partial<TranslationDict>, key: string): string | undefined {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let node: any = dict;
  for (const part of key.split(".")) {
    if (node == null) return undefined;
    node = node[part];
  }
  return typeof node === "string" ? node : undefined;
}

const I18nContext = createContext<{ language: SupportedLanguage; t: (key: TranslationKey) => string; tRaw: (key: string) => string }>({
  language: "en",
  t: (key) => lookup(en, key) ?? key,
  tRaw: (key) => lookup(en, key) ?? key,
});

export function I18nProvider({ language, children }: { language: string; children: React.ReactNode }) {
  const lang = (SUPPORTED_LANGUAGES as readonly string[]).includes(language) ? (language as SupportedLanguage) : "en";
  const value = useMemo(
    () => ({
      language: lang,
      t: (key: TranslationKey) => lookup(DICTS[lang], key) ?? lookup(en, key) ?? key,
      // Same fallback chain as `t`, but not restricted to known dot-path keys —
      // for looking up translations by a dynamic data value (e.g. a muscle
      // group name coming from the exercise library) rather than a literal.
      tRaw: (key: string) => lookup(DICTS[lang], key) ?? lookup(en, key) ?? key,
    }),
    [lang]
  );
  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useT() {
  return useContext(I18nContext);
}
