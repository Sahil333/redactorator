import { useSignedIn } from "./AccountGate";
import { checkoutAddress } from "./client";
import { TripLink } from "./TripLink";

/** Beside what is said of the documents being used up, the way to add more: a visitor signs in, and a free account pays. */
export function MoreDocuments({ className }: { readonly className: string }) {
  const { user, openSignIn } = useSignedIn();
  if (user.state === "visitor")
    return (
      <button type="button" onClick={() => openSignIn("limit")} className={className}>
        Sign in
      </button>
    );
  return (
    <TripLink address={checkoutAddress} className={className}>
      Upgrade
    </TripLink>
  );
}
