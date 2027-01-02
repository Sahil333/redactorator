// The visitor's app in the browser tests (docs/designs/try-before-sign-in.md): a browser where nobody
// has signed in, its dialog, and the page that asks whether the projects made in it move to an account.
import { expect, type Page } from "@playwright/test";
import { accountButton } from "./account";
import { documentButtons, openApp, openPdf, saved, storedNamesIn } from "./app";

/** The header's, which comes before the one beside "You have added your 3 documents.". */
export const signInButton = (page: Page) => page.getByRole("button", { name: "Sign in", exact: true }).first();
export const google = (page: Page) => page.getByRole("link", { name: "Continue with Google" });
export const checkInNow = (page: Page) => page.evaluate(() => dispatchEvent(new Event("online")));
export const newAddress = () => `person-${crypto.randomUUID()}@example.com`;
export const visitorProjects = async (page: Page) => (await storedNamesIn(page, "visitor")).filter((name) => name !== ".localguard");

/** Opens the app as a visitor who has answered the tour's offer; with `offer`, as one who has not. */
export const openAsVisitor = (page: Page, { offer = false }: { readonly offer?: boolean } = {}) => openApp(page, "/", { account: "visitor", offer });

/** Opens the app as a visitor with a project made of `paths`, saved. */
export async function openWith(page: Page, ...paths: readonly string[]): Promise<void> {
  await openAsVisitor(page);
  await openPdf(page, ...paths);
  await expect(documentButtons(page)).toHaveCount(paths.length);
  await saved(page);
}

/** The visitor's menu button, beside "Sign in". */
export const visitorMenuButton = (page: Page) => page.getByRole("button", { name: "Menu", exact: true });

export async function goHome(page: Page): Promise<void> {
  await page.getByRole("navigation", { name: "Breadcrumb" }).getByRole("link", { name: "Projects" }).click();
  await expect(page.getByRole("heading", { name: /^Projects/ })).toBeVisible();
}

/** Renames the project named `from` on the projects page. */
export async function renameProject(page: Page, from: string, to: string): Promise<void> {
  await page.getByRole("button", { name: `Actions for ${from}` }).click();
  await page.getByRole("menuitem", { name: "Rename" }).click();
  await page.getByRole("textbox", { name: "Project name" }).fill(to);
  await page.getByRole("textbox", { name: "Project name" }).press("Enter");
  await expect(page.getByRole("button", { name: to, exact: true })).toBeVisible();
}

/** The sign-in dialog, which also opens by itself as the offer that follows a visitor's first cleaned result. */
export const offer = (page: Page) => page.getByRole("dialog", { name: "Keep going with an account", exact: true });
export const declineOffer = (page: Page) => offer(page).getByRole("button", { name: "Not now" }).click();

/** The page that asks where a visitor's projects go, once someone has signed in. */
export const movePage = (page: Page) => page.getByRole("region", { name: "Move these projects to your account?" });
export const moveButton = (page: Page) => movePage(page).getByRole("button", { name: "Move to my account" });
export const deleteButton = (page: Page) => movePage(page).getByRole("button", { name: "Delete them" });

/** Answers the page with Move, and waits for the app of the account at `email`. */
export async function moveTo(page: Page, email: string): Promise<void> {
  await moveButton(page).click();
  await expect(accountButton(page)).toHaveAccessibleName(`Account: ${email}`);
}

/** Every file under the folder `path` of the browser's private storage, by its path below it, as base64. */
export async function filesUnder(page: Page, path: string): Promise<Record<string, string>> {
  return page.evaluate(async (path) => {
    const found: Record<string, string> = {};
    const walk = async (folder: FileSystemDirectoryHandle, under: string) => {
      for await (const [name, entry] of folder.entries()) {
        if (entry instanceof FileSystemDirectoryHandle) await walk(entry, `${under}${name}/`);
        else if (entry instanceof FileSystemFileHandle) found[`${under}${name}`] = (await (await entry.getFile()).bytes()).toBase64();
      }
    };
    let folder = await navigator.storage.getDirectory();
    for (const name of path.split("/")) folder = await folder.getDirectoryHandle(name);
    await walk(folder, "");
    return found;
  }, path);
}

/** Writes `files`, by their paths, as base64, under the folder `path` of the browser's private storage; "" is its top. */
export async function writeUnder(page: Page, path: string, files: Record<string, string>): Promise<void> {
  await page.evaluate(
    async ({ path, files }) => {
      for (const [name, bytes] of Object.entries(files)) {
        const folders = `${path}/${name}`.split("/").filter((each) => each !== "");
        const file = folders.pop() ?? "";
        let folder = await navigator.storage.getDirectory();
        for (const each of folders) folder = await folder.getDirectoryHandle(each, { create: true });
        const writable = await (await folder.getFileHandle(file, { create: true })).createWritable();
        await writable.write(Uint8Array.fromBase64(bytes));
        await writable.close();
      }
    },
    { path, files },
  );
}

/** The files of the one project among `files`, a visitor folder's, by their paths in the project's own folder. */
export function projectIn(files: Record<string, string>): Record<string, string> {
  return Object.fromEntries(Object.entries(files).filter(([path]) => !path.startsWith(".localguard/")).map(([path, bytes]) => [path.slice(path.indexOf("/") + 1), bytes]));
}
