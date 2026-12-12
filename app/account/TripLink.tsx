import type { ReactNode } from "react";
import { useSignedIn } from "./AccountGate";

/**
 * A link to payment, `address`, that leaves the app the gate's way: it asks first when a restore's
 * results would be lost, saves and closes the open project, and remembers it to open again.
 */
export function TripLink({ address, className, children }: { readonly address: string; readonly className: string; readonly children: ReactNode }) {
  const { leaveFor } = useSignedIn();
  return (
    <a
      href={address}
      className={className}
      onClick={(event) => {
        event.preventDefault();
        leaveFor(address);
      }}
    >
      {children}
    </a>
  );
}
