// The hand-off page (docs/designs/payments-razorpay.md, Technical Plan, section 1): the one page of
// the server that is not the app. Its form posts the person on to Razorpay's Hosted Checkout; a
// script file from our own origin submits it, since the policy allows no inline script.

/** What the hand-off page's form sends Razorpay: set by the server, nothing about the person. */
export interface PayFields {
  /** Hosted Checkout's address. */
  readonly checkoutUrl: string;
  /** The API key's id, public by design. */
  readonly keyId: string;
  readonly subscriptionId: string;
  /** The plan's amount in the currency's smallest unit, and its currency: without them Razorpay's page shows "₹NaN" (E3). */
  readonly amount: number;
  readonly currency: string;
  readonly callbackUrl: string;
  readonly cancelUrl: string;
}

const attribute = (value: string) => value.replace(/[&<>"']/g, (character) => `&#${character.charCodeAt(0)};`);

export function payPage({ checkoutUrl, keyId, subscriptionId, amount, currency, callbackUrl, cancelUrl }: PayFields): string {
  const hidden = (name: string, value: string) => `<input type="hidden" name="${name}" value="${attribute(value)}">`;
  return [
    "<!DOCTYPE html>",
    '<html lang="en">',
    "<head>",
    '<meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    "<title>LocalGuard AI: payment</title>",
    '<script src="/api/v1/billing/pay.js" defer></script>',
    "</head>",
    "<body>",
    '<p id="going">Taking you to Razorpay to pay…</p>',
    '<p id="back" hidden>The payment was not finished. <a href="/">Back to LocalGuard AI</a></p>',
    `<form id="pay" method="post" action="${attribute(checkoutUrl)}">`,
    hidden("key_id", keyId),
    hidden("subscription_id", subscriptionId),
    hidden("amount", String(amount)),
    hidden("currency", currency),
    hidden("recurring", "1"),
    hidden("name", "LocalGuard AI"),
    hidden("description", "Monthly plan"),
    hidden("callback_url", callbackUrl),
    hidden("cancel_url", cancelUrl),
    "<button>Continue to Razorpay</button>",
    "</form>",
    "</body>",
    "</html>",
    "",
  ].join("\n");
}

/**
 * The hand-off page's script: it submits the form, unless the page was reached with Back from
 * Razorpay's, which would otherwise post the person straight back there.
 */
export const payScript = `const [entry] = performance.getEntriesByType("navigation");
if (entry?.type === "back_forward") {
  document.getElementById("going").hidden = true;
  document.getElementById("back").hidden = false;
} else {
  document.getElementById("pay").submit();
}
`;
