const spinner = (
  <span aria-hidden="true" className="inline-grid size-4 shrink-0 place-items-center motion-safe:animate-spin">
    <svg viewBox="0 0 16 16" className="size-4 fill-none stroke-current stroke-[1.6] [stroke-linecap:round]">
      <path d="M14 8A6 6 0 1 1 8 2" />
    </svg>
  </span>
);

/** A turning arc beside text that says what is under way; screen readers read that text instead. */
export function Spinner() {
  return spinner;
}
