// A mark made from a model finding is an ordinary mark to the write path (docs/designs/model-stage.md,
// Technical Plan, section 14): a fake model's hit on the planted name is accepted, the cleaned file
// is saved, and the outside checker in tests/oracle/ judges that the name is gone. The write path
// is not changed by this design.
import { expect } from "@playwright/test";
import { applyAndDownload, firstProject, marks, oneWordPdf, openPdf, projectFile } from "./app";
import { accept, chooseProfile, findingRows, openWithModel, runButton, stageDot } from "./auto";
import { test } from "./coverage";
import { judge } from "./oracle";

test("a name the model found and the user accepted is removed from the cleaned file, with the type of its kind", async ({ page }) => {
  await openWithModel(page, { hits: { 0: [{ text: "Jane Roe", identifier: "person", label: "full_name", strong: true }] } });
  await openPdf(page, oneWordPdf);
  await chooseProfile(page, []);
  await runButton(page).click();
  await expect(stageDot(page, "Model findings")).toHaveAccessibleName("Model findings: 1 to review");
  await stageDot(page, "Model findings").click();
  await expect(findingRows(page)).toHaveText([/Jane Roe/]);

  await accept(page, 1);
  await expect(marks(page)).toHaveText([/Jane Roe/]);
  const project = await projectFile(page, firstProject);
  expect(project).toMatchObject({ documents: [{ marks: [{ type: "person" }] }] });

  const output = await applyAndDownload(page);

  await judge(oneWordPdf, output, [
    { check: "absent", values: ["Jane Roe"] },
    { check: "covered", word: "Jane Roe" },
    { check: "positions", words: ["Jane Roe"] },
    { check: "metadata" },
  ]);
});
