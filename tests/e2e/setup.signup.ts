import { startOidcStandIn } from "../../server/standins/oidc";
import { standIn } from "./account";

/**
 * The payment-off browser run's global setup: starts the sign-in stand-in, and answers the function
 * that stops it. No Razorpay stand-in, since that server has no payment, and nobody signed in.
 */
export default async function setup(): Promise<() => Promise<void>> {
  const oidc = await startOidcStandIn(standIn);
  return () => oidc.close();
}
