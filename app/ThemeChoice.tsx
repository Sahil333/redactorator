import { themes, useTheme, type Theme } from "./theme";

const choices: Record<Theme, { readonly label: string; readonly icon: string }> = {
  light: { label: "Light", icon: "M10 6.5a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7z M10 2v1.8 M10 16.2V18 M2 10h1.8 M16.2 10H18 M4.3 4.3l1.3 1.3 M14.4 14.4l1.3 1.3 M4.3 15.7l1.3-1.3 M14.4 5.6l1.3-1.3" },
  dark: { label: "Dark", icon: "M16 12.3A6.5 6.5 0 0 1 7.7 4 6.5 6.5 0 1 0 16 12.3z" },
  system: { label: "System", icon: "M3 4h14v9.5H3z M7 17h6 M10 13.5V17" },
};

/**
 * Light, Dark or System, as one switch of words in the account menu. Choosing leaves the menu open,
 * so the change can be seen and undone.
 */
export function ThemeChoice() {
  const [theme, choose] = useTheme();
  return (
    <div role="group" aria-label="Theme" className="px-1.5 pt-1 pb-2" onClick={(event) => event.stopPropagation()}>
      <p aria-hidden="true" className="px-1 pb-1.5 text-xs text-ink-muted">
        Theme
      </p>
      <div className="flex rounded-md border border-rule bg-paper p-0.5 text-xs">
        {themes.map((each) => (
          <button
            key={each}
            type="button"
            role="menuitemradio"
            aria-checked={theme === each}
            onClick={() => choose(each)}
            className="flex flex-1 items-center justify-center gap-1.5 rounded px-2 py-1 text-ink-muted hover:text-ink focus:text-ink aria-checked:bg-paper-raised aria-checked:text-ink aria-checked:shadow-[0_0_0_1px_var(--color-rule)]"
          >
            <svg aria-hidden="true" viewBox="0 0 20 20" className="size-3.5 shrink-0 fill-none stroke-current stroke-[1.5] [stroke-linecap:round] [stroke-linejoin:round]">
              <path d={choices[each].icon} />
            </svg>
            {choices[each].label}
          </button>
        ))}
      </div>
    </div>
  );
}
