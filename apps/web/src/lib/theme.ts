import { safeSetItem } from "./safeStorage";

export type Theme = "dark" | "light";

export function getTheme(): Theme {
  return localStorage.getItem("theme") === "light" ? "light" : "dark";
}

export function setTheme(theme: Theme) {
  safeSetItem("theme", theme);
  document.documentElement.classList.toggle("light", theme === "light");
}
