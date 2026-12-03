# TerraScope data tools

Scripts for preparing data that TerraScope reads. They live on this `data-tools` branch, so they
aren't published with the app (the `main` branch is served on the website as-is).

- [`relay/`](relay/): a small Cloudflare Worker that lets the browser read the NARC soil API and METEOR maps.

See [`tools/README.md`](tools/README.md) for converting the WRRDC landslide susceptibility map into
tiles TerraScope can display and read.

The app itself is on the [`main`](https://github.com/sandipism/terrascope/tree/main) branch.
