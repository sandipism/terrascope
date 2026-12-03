/**
 * TerraScope relay: a Cloudflare Worker that forwards requests to a few public data services
 * whose servers don't allow browser requests from other websites (missing or duplicated CORS
 * headers), and returns the response with one correct CORS header.
 *
 *   GET https://<your-worker>.workers.dev/?url=<URL-encoded target URL>
 *
 * It only forwards to the hosts in ALLOWED_HOSTS and only answers your site, so it can't be
 * used as an open proxy. Responses are cached at Cloudflare for a day to spare the sources.
 *
 * Deploy: Cloudflare dashboard → Workers & Pages → Create → Worker → paste this file → Deploy.
 * Then set soil.relay and landslide.relay in TerraScope's js/data/method.js to
 * 'https://<your-worker>.workers.dev/?url='.
 */

const ALLOWED_HOSTS = [
  'soil.narc.gov.np',        // NARC soil API (no CORS header)
  'maps.meteor-project.org'  // METEOR landslide maps (duplicated CORS header)
];

// Sites allowed to use the relay. 'null' lets you test by opening index.html as a local file;
// remove it once you've finished testing.
const ALLOWED_ORIGINS = [
  'https://sandip-acharya.com.np',
  'null'
];

export default {
  async fetch(request) {
    const origin = request.headers.get('Origin') || '';
    const cors = {
      'Access-Control-Allow-Origin': ALLOWED_ORIGINS.includes(origin) ? origin : ALLOWED_ORIGINS[0],
      'Access-Control-Allow-Methods': 'GET, OPTIONS',
      'Vary': 'Origin'
    };
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
    if (request.method !== 'GET') return new Response('Method not allowed', { status: 405, headers: cors });
    if (origin && !ALLOWED_ORIGINS.includes(origin)) return new Response('Origin not allowed', { status: 403, headers: cors });

    let target;
    try { target = new URL(new URL(request.url).searchParams.get('url')); } catch (e) {
      return new Response('Missing or invalid ?url=', { status: 400, headers: cors });
    }
    if (target.protocol !== 'https:' || !ALLOWED_HOSTS.includes(target.hostname)) {
      return new Response('Host not allowed', { status: 403, headers: cors });
    }

    const upstream = await fetch(target.toString(), {
      headers: { 'User-Agent': 'TerraScope relay (+https://sandip-acharya.com.np/terrascope/)' },
      cf: { cacheTtl: 86400, cacheEverything: true }
    });
    const headers = new Headers(upstream.headers);
    headers.delete('Access-Control-Allow-Origin'); // drop the source's own (possibly duplicated) header
    Object.entries(cors).forEach(([k, v]) => headers.set(k, v));
    return new Response(upstream.body, { status: upstream.status, headers });
  }
};
