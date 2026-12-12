import { mkdir, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { chromium, expect, type FullConfig } from "@playwright/test";
import { startOidcStandIn } from "../../server/standins/oidc";
import { account, accountButton, accountIdOf, sharedAccount, sharedAccountIdFile, signedInState, signInAs, standIn } from "./account";

/**
 * The global setup: starts the sign-in stand-in for the run, signs the shared test account in
 * through it, gives that account a grant ten years long with the built `account` command, and
 * saves the signed-in browser state every test starts from and the account's id. The answer stops
 * the stand-in.
 */
export default async function setup(config: FullConfig): Promise<() => Promise<void>> {
  const stopStandIn = (await startOidcStandIn(standIn)).close;
  const browser = await chromium.launch({ channel: "chrome" });
  try {
    const page = await browser.newPage({ ...(config.projects[0]?.use.baseURL !== undefined && { baseURL: config.projects[0].use.baseURL }) });
    await signInAs(page, sharedAccount);
    await expect(accountButton(page)).toHaveText(sharedAccount.email);
    const tenYearsOn = new Date(Date.now() + 10 * 365 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
    account("grant", sharedAccount.email, "--until", tenYearsOn, "--note", "test", "--yes");
    await mkdir(dirname(signedInState), { recursive: true });
    await page.context().storageState({ path: signedInState });
    await writeFile(sharedAccountIdFile, await accountIdOf(page));
  } finally {
    await browser.close();
  }
  return stopStandIn;
}
