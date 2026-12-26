// A session that writes every kind of stored change: the golden test compares what it stores
// with what today's build stored, and the network test watches it for connections.
import { expect, type Page } from "@playwright/test";
import {
  approve,
  asks,
  hideAll,
  proposalGate,
  crossPagePdf,
  dear,
  dragAcrossPages,
  drawBox,
  janeRoe,
  logoA,
  logoB,
  markText,
  mostOfLogo,
  newVersion,
  oneWordPdf,
  openApp,
  openPdf,
  openSettings,
  pickType,
  saved,
  setMode,
  show,
  showCleaned,
  showOriginal,
  changeType,
  review,
} from "./app";

export async function goldenSession(page: Page): Promise<void> {
  // Labelling mode, for link ids. Two copies of one-word.pdf share its name.
  await openApp(page, "/?label");
  await openPdf(page, oneWordPdf, oneWordPdf, crossPagePdf, logoA, logoB);

  await show(page, "one-word.pdf");
  await markText(page, 1, janeRoe, "Person");
  await show(page, "logo-a.pdf");
  await drawBox(page, 1, mostOfLogo, "Redacted");
  await show(page, "cross-page.pdf");
  await page.getByRole("button", { name: "Select text" }).click();
  await expect(page.getByRole("img", { name: "Page 1" })).toBeVisible();
  // From "Jane" at the end of page 1 to "Roe," on page 2, over the running header and footer.
  await dragAcrossPages(page, [1, 237, 107], [2, 96, 87]);
  await pickType(page, "Person");

  await show(page, "one-word.pdf");
  await changeType(page, "Change type of Jane Roe on page 1");
  await pickType(page, "Redacted");
  await page.getByRole("textbox", { name: "Link id for Jane Roe on page 1" }).fill("p1");
  await page.getByRole("button", { name: "Undo" }).click();
  await page.getByRole("button", { name: "Redo" }).click();

  await show(page, "logo-a.pdf");
  await approve(page, asks());
  await show(page, "one-word.pdf");
  await approve(page, asks());

  // The other documents are asked, and Hide marks the values there; Keep visible keeps one, in logo-b.pdf.
  await review(page, "one-word (2).pdf");
  await hideAll(page);
  await markText(page, 1, dear, "Client");
  await (await openSettings(page, "Appearance")).getByText("White", { exact: true }).click();
  await page.keyboard.press("Escape");

  await review(page, "logo-b.pdf");
  await proposalGate(page).getByRole("button", { name: "Keep Part of an image visible" }).click();
  // Its cleaned file is made and checked; a preview is never downloaded, and approving it would store a version.
  await showCleaned(page);
  await showOriginal(page);
  // The eye in Pseudonymise gives that document's values their stand-ins and stores the table; nothing is downloaded.
  await show(page, "one-word (2).pdf");
  await setMode(page, "Pseudonymise");
  await showCleaned(page);
  await showOriginal(page);
  await setMode(page, "Redact");

  await saved(page);
  await page.reload();
  await show(page, "one-word.pdf");
  await newVersion(page);
  await markText(page, 1, dear, "Redacted");
  await saved(page);
  await expect(page.getByRole("alert")).toHaveCount(0);
}
