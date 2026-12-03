# TerraScope relay

`cloudflare-worker.js` is a ~40-line Cloudflare Worker that lets TerraScope (running in the browser
on your site) read two data services whose servers block cross-site browser requests:

- **NARC soil API** (`soil.narc.gov.np`): sends no CORS header.
- **METEOR landslide maps** (`maps.meteor-project.org`): sends the CORS header twice, which browsers reject.

## Set up (about 10 minutes, free)

1. Sign up at https://dash.cloudflare.com (the free plan is enough).
2. **Workers & Pages → Create → Create Worker**, name it e.g. `terrascope-relay`, **Deploy**.
3. **Edit code**, replace everything with `cloudflare-worker.js`, **Deploy**.
4. Test in a browser:
   `https://terrascope-relay.<you>.workers.dev/?url=https%3A%2F%2Fsoil.narc.gov.np%2Fsoil%2Fapi%2Fsoildata%3Flat%3D27.64%26lon%3D85.285`
   It should return soil JSON.
5. In TerraScope's `js/data/method.js` (main branch) set both:
   ```js
   soil:      { ..., relay: 'https://terrascope-relay.<you>.workers.dev/?url=' }
   landslide: { ..., relay: 'https://terrascope-relay.<you>.workers.dev/?url=' }
   ```
   Then bump the version in `index.html` and update the website's submodule.

The relay only forwards to the hosts in `ALLOWED_HOSTS` and only answers the origins in
`ALLOWED_ORIGINS`. Responses are cached for a day. The free plan allows 100,000 requests a day.
