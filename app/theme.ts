import { useSyncExternalStore } from "react";

// The app's theme, kept in this browser. "system" keeps nothing and sets no data-theme, so the
// page follows the computer's light or dark setting, live (styles.css).

export const themes = ["light", "dark", "system"] as const;
export type Theme = (typeof themes)[number];

const KEY = "theme";
const listeners = new Set<() => void>();

function saved(): Theme {
  const value = localStorage.getItem(KEY);
  return themes.find((theme) => theme === value) ?? "system";
}

function show(theme: Theme): void {
  if (theme === "system") delete document.documentElement.dataset.theme;
  else document.documentElement.dataset.theme = theme;
  for (const listener of listeners) listener();
}

/** Shows the saved theme before the first render, and follows a theme chosen in another tab. */
export function startTheme(): void {
  show(saved());
  window.addEventListener("storage", (event) => {
    if (event.key === KEY || event.key === null) show(saved());
  });
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** The theme chosen, and how to choose another, which shows at once and is kept. */
export function useTheme(): readonly [Theme, (theme: Theme) => void] {
  const theme = useSyncExternalStore(subscribe, saved);
  const choose = (chosen: Theme) => {
    if (chosen === "system") localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, chosen);
    show(chosen);
  };
  return [theme, choose];
}
