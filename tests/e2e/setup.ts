import { mkdir, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { chromium, expect, type FullConfig } from "@playwright/test";
import { startOidcStandIn } from "../../server/standins/oidc";
import { startStripeStandIn } from "../../server/standins/stripe";
import { account, accountButton, accountIdOf, sharedAccount, sharedAccountIdFile, signedInState, signInAs, standIn, stripeStandIn } from "./account";

/**
 * The global setup: starts the sign-in and Stripe stand-ins for the run, signs the shared test
 * account in through the first, gives that account a grant ten years long with the built `account`
 * command, and saves the signed-in browser state every test starts from and the account's id. The
 * answer stops the stand-ins.
 */
export default async function setup(config: FullConfig): Promise<() => Promise<void>> {
  const baseURL = config.projects[0]?.use.baseURL;
  const oidc = await startOidcStandIn(standIn);
  const stripe = await startStripeStandIn({
    secretKey: stripeStandIn.secretKey,
    port: stripeStandIn.port,
    ...(baseURL !== undefined && { webhook: { url: `${baseURL}/api/v1/stripe/webhook`, secret: stripeStandIn.webhookSecret } }),
  });
  const stopStandIns = async () => {
    await oidc.close();
    await stripe.close();
  };
  const browser = await chromium.launch({ channel: "chrome" });
  try {
    const page = await browser.newPage({ ...(baseURL !== undefined && { baseURL }) });
    await signInAs(page, sharedAccount);
    await expect(accountButton(page)).toHaveAccessibleName(`Account: ${sharedAccount.email}`);
    const tenYearsOn = new Date(Date.now() + 10 * 365 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
    account("grant", sharedAccount.email, "--until", tenYearsOn, "--note", "test", "--yes");
    await mkdir(dirname(signedInState), { recursive: true });
    await page.context().storageState({ path: signedInState });
    await writeFile(sharedAccountIdFile, await accountIdOf(page));
  } finally {
    await browser.close();
  }
  return stopStandIns;
}
