import assert from "node:assert/strict";

// Start with a project dashboard in main and the side panel closed. Both
// projects must exist in the private profile. Use the normal picker each time.
export async function checkProjectPicker(page, first, second) {
  const pane = page.locator("#pane:visible");
  const name = pane.locator("#name");
  const key = async (k) => {
    await pane.locator("canvas").focus();
    await page.keyboard.press(k);
  };
  const open = async (project) => {
    if (project) {
      await page
        .locator(
          'button[title="Switch project"],button[aria-label="Switch project"]',
        )
        .first()
        .click();
      await page.getByText(project, { exact: true }).last().click();
      await page
        .locator(
          'button[title="Switch project"],button[aria-label="Switch project"]',
        )
        .first()
        .filter({ hasText: project })
        .waitFor();
      await page
        .locator(
          'button[title="New pane"]:visible,button[aria-label="New pane"]:visible',
        )
        .last()
        .click();
    } else
      await page
        .getByRole("button", { name: "Show side panel", exact: true })
        .click();
    await page.locator('.lens-new-pane-tab[title="Wander"]').click();
    await page.getByText("Open Wander", { exact: true }).first().click();
    await page
      .getByText("Open Wander", { exact: true })
      .first()
      .waitFor({ state: "hidden" });
    await pane.waitFor();
  };
  const files = pane.locator("#projects dialog");
  const use = async (action) => {
    await pane
      .locator("#projects > button")
      .filter({ hasText: action })
      .click();
    await files.getByText(/Current project/).waitFor();
    if (action === "Save") await files.locator("input").fill("Study");
    await files.getByRole("button", { name: action, exact: true }).click();
    await files.waitFor({ state: "hidden" });
  };
  const add = async (shape) => {
    await pane.locator('[data-new="' + shape + '"]').click();
    await pane.locator('[data-mode="object"]').click();
    await use("Save");
    await key("Delete");
  };
  await open();
  await add("box");
  await open(second);
  await key("Control+z");
  assert.equal(await name.textContent(), "New model");
  await add("cylinder");
  await open(first);
  await key("Control+z");
  assert.equal(await name.textContent(), "box");
  await key("Delete");
  await use("Open");
  assert.equal(await name.textContent(), "box");
  await open(second);
  await use("Open");
  assert.equal(await name.textContent(), "cylinder");
}
