# Wander

Offline 3D modeling for Lens. Shape a mesh by hand or edit its Sculta script.

Built with [Sculta](https://github.com/wrong-nebula/sculta) (MIT). Sculta supplies the offline script engine, polygon conversion, GLB and STL writers, and the vector math used in our Rust module. We built the Lens pane, WebGL viewport, gesture and selection tools, model history and project storage.

Open **Wander** from the Lens pane picker.

## Try a cup

Choose **Cylinder**, click the Z end of the compass and select the top face. Press **I**, **3**, **Enter** to leave a rim. Press **E**, **-**, **3**, **5**, **Enter** to hollow the cylinder. Right-drag to orbit and scroll to zoom.

**Tab** switches between objects and mesh editing. **1**, **2** and **3** select points, edges and faces. Shift-click extends a selection. Double-click selects a loop. Drag the arrows or use **G** to move, **R** to rotate and **S** to scale. **X**, **Y** or **Z** locks the axis during a gesture. Escape cancels. Click the viewport before using **Ctrl+Z** or **Ctrl+Shift+Z** for model history.

## Shape a mesh

In Edit mode, use **K** and click across a ring of quads to cut a loop. Select an edge or a simple rim, press **B**, and drag to bevel. Scroll during the bevel to round it. Click to confirm or press Escape to cancel.

Press **O** to toggle soft influence. During a move, rotation or scale, scroll to change the reach. Press **M** to merge selected points at their center or **F** to fill a selected closed boundary. **Smooth** rounds the visible and exported surface with two subdivision passes. Toggle it off to see the original mesh.

## Apply code

Open **Script**, replace the text and press **Ctrl+Enter** or **Apply**.

```
units("cm")
seat = box(40, 32, 5)
```

Applying replaces the scene in one undo step. A failed script leaves the model intact. Sculta runs in a disposable local worker. Hand edits produce a snapshot of the current geometry as `facets`. The first hand edit keeps the written source as a version in the project. **Show the written script** recalls it. Reapplying it asks before replacing hand edits. One undo restores them. The text field has its own text undo.

## Files

- Open or drop OBJ or STL up to 16 MB and 30,000 faces. Dropping onto an existing scene adds an object. OBJ can retain quads. STL supplies triangles. The editor fits very large or very small imports to a 60 cm span.
- **Save** stores a named model, its source and any draft on this device under the pane's project scope. A pane without a project uses device-local storage. **Open** restores a saved model. This storage stays in the Lens profile.
- Export closed, consistently wound meshes to GLB or binary STL. Exported geometry does not include the editable script.

## Engine checks

From this folder with Node.js 22.18 or later, run `node --test engine/export.test.mjs`. This uses the bundled Wasm files offline. To rebuild the gesture module on a Rust build host with rustup, run `./core/build.sh`. It runs the native tests and compiles for wasm32-unknown-unknown.

## Source and license

Lens code is MIT licensed. Sculta is MIT licensed by wrong-nebula and Sculta contributors. See [their notice](engine/LICENSE). The [pinned upstream tree](https://github.com/wrong-nebula/sculta/tree/b7079ac750f59270f8466f65af9dbf2e28db71de) supplies `engine/lib/edge.mjs` and `engine/wasm/sculta.wasm` unchanged. The Wasm SHA-256 is `9e923607191d44b9928927f1a94df6a74a9fc29715e7d245ec73e5c5582c7fda`. The gesture core uses the same tree's Vec3 math with serialization derives removed.

## Standalone package

On Windows or Linux with Node.js 22.18 or later, run `npm ci --ignore-scripts` and `npm run verify` from this checkout. The build writes a prebuilt plugin archive and checksum to `dist/`. Use `npm run build` to package without the tests. No Lens checkout is required.

The experimental package includes the manifest, logo, licenses, notices and one browser module with both Wasm engines and its worker embedded. Lens supplies React, React DOM and the JSX runtime. React is a development dependency for verification only. The package needs a compatible Lens plugin manager. Current bundled Lens builds still use the source entry. Browser interaction checks in `tests/` take a Playwright page from an isolated Lens host.

For an optional native test and gesture module rebuild, provide rustc and its wasm32-unknown-unknown target and run `npm run build:core`. The upstream Sculta binary remains unchanged. See [third-party notices](THIRD_PARTY.md).
