/** A switch's track and knob, drawn on or off; what holds it is the control. */
export function SwitchTrack({ on }: { readonly on: boolean }) {
  return (
    <span aria-hidden="true" className={`relative h-5 w-9 shrink-0 rounded-full border ${on ? "border-accent bg-accent" : "border-field bg-paper-sunk"}`}>
      <span className={`absolute top-0.5 left-0.5 size-3.5 rounded-full transition-transform motion-reduce:transition-none ${on ? "translate-x-4 bg-paper-raised" : "bg-field"}`} />
    </span>
  );
}
