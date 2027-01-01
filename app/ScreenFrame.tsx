import type { ReactNode } from "react";
import { Logo } from "./Logo";

/**
 * A screen with no project open, the projects page, one of the account gate's pages or
 * `UnsupportedBrowser`: a header with the logo and `header` beside it, over `children` on the
 * projects page's background.
 */
export function ScreenFrame({ header, children }: { readonly header?: ReactNode; readonly children: ReactNode }) {
  return (
    <div className="relative grid h-full grid-cols-1 grid-rows-[auto_minmax(0,1fr)] bg-paper-sunk">
      <header className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-rule bg-paper-raised px-4 py-2.5">
        <Logo />
        {header}
      </header>
      {children}
    </div>
  );
}
