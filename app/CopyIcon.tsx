/** Two sheets, one over the other: what copies. */
export const copyIcon = "M8.5 7.5h7a1 1 0 0 1 1 1v7a1 1 0 0 1-1 1h-7a1 1 0 0 1-1-1v-7a1 1 0 0 1 1-1Z M12.5 7.5v-3a1 1 0 0 0-1-1h-7a1 1 0 0 0-1 1v7a1 1 0 0 0 1 1h3";

const tickIcon = "M4.5 10.5 8 14l7.5-8";

/** A copy button's icon, a tick while it shows that its text was copied. */
export function CopyIcon({ copied }: { readonly copied: boolean }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 20 20" className="size-4 fill-none stroke-current stroke-[1.5] [stroke-linecap:round] [stroke-linejoin:round]">
      <path d={copied ? tickIcon : copyIcon} />
    </svg>
  );
}
