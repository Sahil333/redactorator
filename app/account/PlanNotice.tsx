import { plural } from "../marks";
import { useSignedIn } from "./AccountGate";
import { freeDocuments } from "./client";

/**
 * For a free account, beside where files are added: how many documents it may still add, and that
 * removing one gives nothing back. A paid account sees nothing.
 */
export function PlanNotice({ className }: { readonly className: string }) {
  const { account } = useSignedIn();
  if (account.state !== "free") return null;
  // Slice 5 adds "Upgrade" at 0, a link to checkout, after the sentence.
  return (
    <p className={className}>
      {account.remaining === 0
        ? `You have used your ${freeDocuments} free documents.`
        : `${plural(account.remaining, "free document")} left. Each file you add uses one, and removing it won't give it back.`}
    </p>
  );
}
