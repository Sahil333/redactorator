import { useEffect, useRef, type ComponentProps } from "react";

interface TickBoxProps extends Omit<ComponentProps<"input">, "type" | "onChange" | "checked"> {
  /** Every place it stands for is ticked. */
  readonly all: boolean;
  /** Some are: it then shows a dash. */
  readonly some: boolean;
  /** Ticks all, or unticks all once all are ticked. */
  readonly onTick: (ticked: boolean) => void;
}

/** A box that stands for several places: ticked while all are, a dash while only some are. */
export function TickBox({ all, some, onTick, ...input }: TickBoxProps) {
  const ref = useRef<HTMLInputElement>(null);
  const mixed = some && !all;
  useEffect(() => {
    if (ref.current !== null) ref.current.indeterminate = mixed;
  }, [mixed]);
  return <input {...input} ref={ref} type="checkbox" checked={all} onChange={() => onTick(!all)} />;
}
