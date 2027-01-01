import assert from "node:assert/strict";

// Run with an empty, isolated Lens model pane in a Playwright page.
export async function checkScriptHistory(page) {
  const click = (name) =>
    page.getByRole("button", { name, exact: true }).click();
  const source = page.getByLabel("Sculta script");
  const viewport = page.locator("canvas#view");
  const code = 'units("cm")\nseat = box(40, 32, 5)';
  await click("Script");
  await source.fill(code);
  await click("Apply");
  await page.locator("#result").getByText("Applied", { exact: true }).waitFor();
  await viewport.focus();
  for (const key of ["g", "z", "5", "Enter"]) await page.keyboard.press(key);
  const facets = await source.inputValue();
  assert.match(facets, /facets\(/);
  await page.keyboard.press("Control+z");
  assert.equal(await source.inputValue(), code);
  await page.keyboard.press("Control+Shift+z");
  assert.equal(await source.inputValue(), facets);
  await page.locator("#projects > button").last().click();
  const files = page.locator("#projects dialog");
  await files.locator("input").fill("Seat");
  await files.getByRole("button", { name: "Save", exact: true }).click();
  await files.waitFor({ state: "hidden" });
  await viewport.focus();
  await page.keyboard.press("Control+z");
  await page.locator("#projects > button").first().click();
  await files.getByRole("button", { name: "Open", exact: true }).click();
  await files.waitFor({ state: "hidden" });
  assert.equal(await source.inputValue(), facets);
  await click("Show the written script");
  assert.equal(await source.inputValue(), code);
  await click("Apply");
  await page.locator("#replace").getByText("Cancel").click();
  await click("Current mesh");
  assert.equal(await source.inputValue(), facets);
  await click("Show the written script");
  await source.press("Control+Enter");
  await click("Replace hand edits");
  await page.locator("#result").getByText("Applied", { exact: true }).waitFor();
  await viewport.focus();
  await page.keyboard.press("Control+z");
  assert.equal(await source.inputValue(), facets);
}

// Start with an empty model. Both forms of replacement must branch history.
export async function checkReplacementHistory(page) {
  const pane = page.locator("#pane");
  const key = async (k) => {
    await pane.locator("canvas").focus();
    await page.keyboard.press(k);
  };
  const click = (name) =>
    pane.getByRole("button", { name, exact: true }).click();
  const undo = () => key("Control+z");
  await click("Box");
  await click("Object");
  await key("Delete");
  await click("Cylinder");
  await undo();
  await pane.locator("#blankHistory [data-do=undo]").click();
  assert.equal(await pane.locator("#name").textContent(), "box");
  await key("Control+Shift+z");
  await pane.locator("input#file").setInputFiles({
    name: "panel.obj",
    mimeType: "text/plain",
    buffer: Buffer.from("v 0 0 0\nv 8 0 0\nv 8 5 0\nf 1 2 3\n"),
  });
  await pane
    .locator("#name")
    .filter({ hasText: "panel" })
    .waitFor({ state: "attached" });
  await key("Control+Shift+z");
  assert.equal(await pane.locator("#name").textContent(), "panel");
  await undo();
  await undo();
  assert.equal(await pane.locator("#name").textContent(), "box");
}

// Start in an empty pane. Invalid topology edits must not branch history.
export async function checkShapingHistory(page) {
  const pane = page.locator("#pane:visible");
  const smooth = pane.locator('[data-flip="smooth"]');
  await pane.locator('[data-new="box"]').click();
  await pane.locator('[data-tool="select"]').click();
  await pane.locator('[data-eye="2+"]').click();
  const canvas = pane.locator("canvas");
  // Wait for the orbit to finish before picking the top face.
  await page.waitForTimeout(550);
  await canvas.click();
  await smooth.click();
  await pane.locator('#dock [data-do="undo"]').click();
  assert.equal(await smooth.getAttribute("aria-pressed"), "false");
  await pane.locator("canvas").focus();
  for (const key of ["b", "2", "0", "Enter"]) await page.keyboard.press(key);
  await pane.locator("#say").filter({ hasText: /smaller bevel/ }).waitFor();
  assert.equal(await pane.locator('#dock [data-do="redo"]').isEnabled(), true);
  for (const key of ["Escape", "1", "a", "f", "m", "Control+Shift+z"])
    await page.keyboard.press(key);
  assert.equal(await smooth.getAttribute("aria-pressed"), "true");
}

// Run in a new isolated project. Use the real model store and picker.
export async function checkSmoothHistory(page, project) {
  const {loopCut, smoothFits} = await import("../ui/mesh.js");
  const mesh = {v: [], f: []};
  for (let y = 0; y <= 125; y++) {
    for (let x = 0; x <= 50; x++) {
      const i = mesh.v.push([x, y, 0]) - 1;
      if (x && y) mesh.f.push([i-52, i-51, i, i-1]);
    }
  }
  assert.ok(smoothFits([mesh]));
  const larger = structuredClone(mesh);
  assert.ok(loopCut(larger, "0_1", 0.5));
  assert.equal(smoothFits([larger]), false);
  const pane = page.locator("#pane:visible");
  const dialog = pane.locator("#projects dialog");
  const smooth = pane.locator('[data-flip="smooth"]');
  const canvas = pane.locator("canvas");
  const store = async (values) => page.evaluate(({project, values}) =>
    new Promise((resolve, reject) => {
      const db = indexedDB.open("lens.model");
      db.onupgradeneeded = () => db.result.createObjectStore("models");
      db.onerror = () => reject(db.error);
      db.onsuccess = () => {
        const tx = db.result.transaction("models", values ? "readwrite" : "readonly");
        const models = tx.objectStore("models");
        let read;
        if (values) {
          for (const [name, m] of Object.entries(values)) {
            const data = {active: 0, objs: [{name, m, level: 2}]};
            models.add(JSON.stringify(data), [project, name]);
          }
        } else read = models.get([project, "After"]);
        tx.oncomplete = () => { db.result.close(); resolve(read?.result); };
        tx.onabort = () => reject(tx.error);
      };
    }), {project, values});
  await store({Grid: mesh, Larger: larger});
  const open = async (name) => {
    await pane.locator("#projects > button").first().click();
    await dialog.locator("select").selectOption(name);
    await dialog.getByRole("button", {name: "Open", exact: true}).click();
  };
  await open("Grid");
  await dialog.waitFor({state: "hidden"});
  await pane.locator('[data-mode="edit"]').click();
  await pane.locator('[data-eye="2+"]').click();
  await page.waitForTimeout(550);
  await smooth.click();
  await pane.locator('#dock [data-do="undo"]').click();
  assert.equal(await smooth.getAttribute("aria-pressed"), "true");
  await pane.locator('[data-tool="loop"]').click();
  await canvas.click();
  await pane.locator("#say").filter({hasText: /100,000/}).waitFor();
  assert.ok(await pane.locator('#dock [data-do="redo"]').isEnabled());
  await open("Larger");
  await dialog.getByRole("alert").filter({hasText: /100,000/}).waitFor();
  await dialog.getByRole("button", {name: "Cancel"}).click();
  await pane.locator("#projects > button").last().click();
  await dialog.locator("input").fill("After");
  await dialog.getByRole("button", {name: "Save", exact: true}).click();
  await dialog.waitFor({state: "hidden"});
  assert.deepEqual(JSON.parse(await store()).objs, [{name: "Grid", m: mesh, level: 2}]);
  await pane.locator('#dock [data-do="redo"]').click();
  assert.equal(await smooth.getAttribute("aria-pressed"), "false");
}
