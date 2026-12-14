# QRmote 3D Studio Asset Pipeline

This folder contains the reproducible screenshot + Blender rendering pipeline used to generate the photorealistic smartphone visuals on the QRmote landing page using **real screenshots** of `public/c.html`:

- `public/assets/hero-stage.jpg` (`1920×1080`) — Hero floating smartphone (`Your amazing game`)
- `public/assets/layouts/{ps,xbox,nintendo,retro,mini,trackball,gyro,custom}.jpg` (`1600×900`) — 8 individual carousel slides covering all 5 layouts, both special steering modes, and a fully customized `/cmd` layout

Everything in `render-assets/` stays outside `public/`, so it is never deployed to Firebase Hosting.

## Files

- **`capture-screens.mjs`** — Starts a local static server for `public/`, launches headless Microsoft Edge / Google Chrome over the Chrome DevTools Protocol (no npm packages required), and captures crisp 2× Retina (`1688×780`) screenshots into `render-assets/screens/`:
  - `hero.png` — PlayStation layout (`Your amazing game`)
  - `ps.png` — PlayStation layout (`PlayStation layout`)
  - `xbox.png` — Xbox layout (`Xbox layout`)
  - `nintendo.png` — Nintendo layout (`Nintendo layout`)
  - `retro.png` — Retro layout (`Retro layout`)
  - `mini.png` — Minimal layout (`Minimal layout`)
  - `trackball.png` — Minimal + Virtual 3D Trackball (`Trackball mode`)
  - `gyro.png` — Minimal + Live Gyro Tilt (`Gyro mode`)
  - `custom.png` — Fully customized `/cmd` layout (`Custom layout`)
- **`build-and-render.py`** — Blender Python script that procedurally constructs the beveled titanium smartphone, maps the real OLED screenshots 1:1 onto rounded screen geometry, sets up studio Cycles lighting, saves the reusable `.blend` scenes, and renders the final JPEGs straight into `public/assets/`.
- **`qrmote-hero.blend`** — Saved Blender scene for `public/assets/hero-stage.jpg`.
- **`qrmote-showcase.blend`** — Saved Blender scene for the single-phone carousel stage (`public/assets/layouts/*.jpg`).

## Regenerating Assets After Layout or Style Changes

Run both steps from the repository root (`qrmote/`):

### 1. Re-capture real controller screenshots

```powershell
node render-assets/capture-screens.mjs
```

- Uses Microsoft Edge or Google Chrome automatically (set `$env:CHROME_PATH` to override).
- Rewrites all 8 PNGs in `render-assets/screens/`.

### 2. Re-render the Blender studio images

**Option A — Rebuild scenes from script & render everything (recommended):**

```powershell
& "C:\Program Files\Blender Foundation\Blender 2.92\blender.exe" --background --python render-assets/build-and-render.py -- --all --samples 56
```

To render only one target (or preview faster with fewer samples):

```powershell
# Hero only
& "C:\Program Files\Blender Foundation\Blender 2.92\blender.exe" --background --python render-assets/build-and-render.py -- --scene hero --samples 56

# All 7 carousel slides only
& "C:\Program Files\Blender Foundation\Blender 2.92\blender.exe" --background --python render-assets/build-and-render.py -- --scene showcase --samples 56
```

**Option B — Re-render directly from a saved `.blend` file:**

Because `qrmote-hero.blend` and `qrmote-showcase.blend` reference `render-assets/screens/*.png` as external image textures, if you tweaked camera/lighting interactively in the Blender GUI and saved, you can render directly:

```powershell
& "C:\Program Files\Blender Foundation\Blender 2.92\blender.exe" --background render-assets/qrmote-hero.blend --render-output //..\public\assets\hero-stage.jpg --render-frame 1
```

### 3. Deploy to Firebase Hosting

```powershell
npx.cmd -y firebase-tools@latest deploy --only hosting --project qrmote --non-interactive
```

## Notes & Customization

- **Adding or editing slides:** Update the `SHOTS` array in `capture-screens.mjs`, `SHOWCASE_SLIDES` in `build-and-render.py`, and the `SLIDES` array in `public/index.html`.
- **Interactive editing:** Open `qrmote-hero.blend` or `qrmote-showcase.blend` in Blender to inspect materials (`PhoneTitanium`, `PhoneBezelGlass`, `*_ScreenMat`, `StudioSlate`, `BrushedAluminum`), lights, or camera framing.
- **Render engine:** Uses Cycles CPU + `OPENIMAGEDENOISE` for maximum compatibility across Blender versions and GPUs (~15–25 seconds per frame).
