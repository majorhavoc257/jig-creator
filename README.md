# Jig Creator

A self-hosted web app for designing 3D-printed holding jigs for laser engravers. Pick your laser (for example the xTool F1 Ultra) and your 3D printer (for example the Bambu Lab P2S), add the items you engrave with sliders, and the app packs a pocket for each one onto a jig that fits both machines. You see it live in 3D, then export an STL to print and an SVG placement template for your laser software.

## Features (phase 1)

- Laser profiles: xTool F1 Ultra (220 x 220 mm) and xTool F1 (115 x 115 mm).
- Printer profiles: Bambu Lab P2S (256 x 256 x 256 mm) and a generic 220 mm printer. The jig is limited to whichever is smaller, the laser work area or the print plate.
- Filament profiles with default clearance: PLA 0.3 mm, PETG 0.4 mm. Each item can override it.
- Items: circle, rectangle or rounded rectangle, with sliders for size, height, quantity and clearance. Presets for tins, tumbler lids, slate coasters, metal cards and phone cases (approximate sizes, measure yours).
- Auto-layout: compact grid for identical items, hex packing for circles when it fits more, MaxRects packing for mixed items with rotation. "Fill the jig" works out the most copies that fit.
- Live 3D view with the laser work area, its margin, and the printer limit. 3D and top views.
- Exports: STL of the jig (floor plus pocketed walls, Z up), a test-fit ring for one pocket, a placement SVG in millimetres sized to the laser work area, and the project as JSON.
- Screw-down mounting: for lasers with a tapped bed (the F1 Ultra has M4 holes on 35 mm centres), the app slides the packed items over the bed hole grid to find where up to four screw holes land in solid material, often in the gaps between round items, and cuts counterbored M4 holes there. Packing density is unchanged; in "Fit to items" mode the jig may grow a few millimetres to take a corner hole. A suggested screw length is shown. "Hole grid SVG" exports the bed's hole pattern so you can frame or engrave it on paper and check it lines up; use Grid shift X/Y to correct it.
- Saved jigs on the server, under `/data`.

## Run on Unraid

The GitHub Actions workflow builds `ghcr.io/majorhavoc257/jig-creator:latest` on every push to `main`.

Because the repo is private, the image is private too. Either make the package public under GitHub > Your profile > Packages > jig-creator > Package settings, or log Unraid in to GHCR once from the Unraid terminal with a personal access token that has `read:packages`:

```sh
docker login ghcr.io -u majorhavoc257
```

### Option A: Docker template

1. Copy `unraid/jig-creator.xml` to `/boot/config/plugins/dockerMan/templates-user/my-jig-creator.xml` on the flash drive.
2. In the Docker tab, click Add Container and pick `jig-creator` from the template list.
3. Check the port (default 8085) and app data path, then Apply.

### Option B: Docker Compose

With the Compose Manager plugin, use `docker-compose.yml` from this repo.

Then open `http://<your-unraid-ip>:8085`.

| Setting | Value |
| --- | --- |
| Port | 8080 in the container |
| App data | `/mnt/user/appdata/jig-creator` mapped to `/data` |
| `TZ` | Your time zone |
| `APP_PASSWORD` | Optional. Turns on a browser password prompt (any user name). |

Saved jigs live in `/data/projects`, and edited machine profiles in `/data/profiles.json`. Back up the app data folder.

## Using the jig

1. Print the test-fit ring for an item first and check the fit. Adjust the clearance slider if it is too tight or loose.
2. Export the STL and print it flat on the plate.
3. With screw holes on, screw the jig to the bed through its counterbores. Without them, push the jig into the top-left corner of the work area, inset by the laser margin (5 mm on the F1 Ultra). The status bar shows where the jig sits on the bed.
4. Import the placement SVG into xTool Creative Space. It is the size of the work area, with item outlines (blue) and centre marks (red). Line your artwork up with each outline, then delete the outlines and marks before engraving.

## Develop

```sh
npm install
npm run dev     # API on :8080, Vite on :5173
npm test        # layout and export tests
npm run build   # type check and build to dist/
npm start       # serve dist/ and the API on :8080
```

## Roadmap

1. Core jig (this release).
2. Alignment tabs, 3MF export, editing machine profiles in the UI.
3. Conveyor mode for the F1 Ultra (220 x 550 mm).
4. Drag to fine-tune, finger notches, raised slot numbers, per-item pocket depth.
5. Custom outlines from SVG or DXF, tiling for jigs bigger than the print plate.
