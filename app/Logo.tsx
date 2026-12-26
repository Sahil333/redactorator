/** The product's name as the page's heading, after its mark: a shield whose top corner folds like a page's. */
export function Logo() {
  return (
    <h1 className="flex shrink-0 items-center gap-2 font-display font-semibold text-xl whitespace-nowrap tracking-tight text-brand-ink">
      <svg viewBox="0 0 40 46" aria-hidden="true" className="h-7 w-auto shrink-0">
        <path d="M4 4H27L36 13V27C36 34 29 39 20 43C11 39 4 34 4 27Z" fill="none" stroke="currentColor" strokeWidth="4" strokeLinejoin="round" />
        <path d="M27 4V13H36" fill="none" stroke="currentColor" strokeWidth="3" strokeLinejoin="round" />
        <path d="M11 11H19V36C14 33 11 30 11 26Z" className="fill-brand" />
      </svg>
      <span>
        LocalGuard <span className="text-brand">AI</span>
      </span>
    </h1>
  );
}
