# TerraScope land screening prototype

A self-contained, responsive web feature prototype for an early-stage Nepal land-risk screening product.

## Open it

Open `index.html` in a browser. The app uses plain HTML, CSS, and JavaScript, so it has no package installation or build step.

## What works in the prototype

- Edit the site name and coordinates; the map header and coordinate display update.
- Choose an intended use and enter an optional plot area.
- Add an illustrative sample parcel outline.
- Generate a structured demonstration report and export it as a text file.
- Responsive sidebar navigation and map zoom controls.

## Important limitation

The map is an illustrative drawing and the report is sample content. No map service, cadastral layer, Nepal hazard source, terrain service, soil data, AI model, or backend is connected. The report states this clearly and must not be treated as an assessment of the entered coordinates.

## Embedding in a future website

For a first integration, host this folder at a route such as `/tools/land-screening/` and embed it in a page with an iframe. For a production integration, move the form, map, and report into the host website's component system, then connect authenticated data services behind a backend. Keep data provenance and uncertainty visible in every report.
