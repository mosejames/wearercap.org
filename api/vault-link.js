import { CHRISTMAS_WEEK_SLUG, CHRISTMAS_WEEK_DAYS, christmasDayForLink, christmasDayQuery } from '../src/vault/christmas-days.js';
import { raffleShareHandler } from '../server/raffle-share.js';
import { describePrivateShare, sharePreviewCopy } from '../src/vault/sharePreview.js';
// ---------------------------------------------------------------------------
// Share cards for the Amistad Vault.
//
// The vault is a hash router, and a fragment never reaches the server. Text
// somebody `/ami-vault/#/e/welcome-party` and the scraper that builds the
// preview only ever sees the one static page: same picture, same headline,
// no clue which event it is. That is the same problem the Uniform Exchange
// has, and this is the same answer — see api/link.js.
//
//   /ami-vault/e/<slug>   an invitation to add photos to one event
//
// This answers with tags written for that event, then bounces a real visitor
// into the app. The old hash links still work exactly as they did.
//
// Event invites use branded PNGs. Individual-photo links reuse their existing web JPEG.
// ---------------------------------------------------------------------------

const SITE = 'https://wearercap.org';

// /rcap-capsule/e/<slug> arrives here with vault=rcap; everything else is Amistad.
const VAULTS = {
  amistad: {
    house: 'amistad', path: 'ami-vault', name: 'The Amistad Vault', short: 'Amistad Vault',
    og: 'Our Amistad memories', theme: '#db0032',
    blurb: 'One house, one school year, every photo. Add yours from your phone in under a minute.',
    eventLine: 'Photos and videos from our House of Friendship.',
    img: `${SITE}/api/vault-og?vault=amistad&v=6`,
  },
  rcap: {
    house: 'rcap', path: 'rcap-capsule', name: 'The RCAP Capsule', short: 'RCAP Capsule',
    og: 'RCA memories, every house', theme: '#1a2a56',
    blurb: 'Every RCA family, every all-school event, every photo. Add yours and count it for your house.',
    eventLine: 'Photos and videos from every RCA family. Add yours and count it for your house.',
    img: `${SITE}/api/vault-og?vault=rcap&title=${encodeURIComponent('Every family. Every photo.')}&v=3`,
  },
};

const esc = (s) =>
  String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');

const SUPA = process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL;
const KEY = process.env.VITE_SUPABASE_ANON_KEY || process.env.SUPABASE_ANON_KEY;

// Dates render in school time, not the reader's timezone.
const when = (startsOn, endsOn) => {
  if (!startsOn) return '';
  const fmt = (d) =>
    new Date(`${d}T12:00:00`).toLocaleDateString('en-US', {
      weekday: 'long', month: 'long', day: 'numeric', timeZone: 'America/New_York',
    });
  if (!endsOn || endsOn === startsOn) return fmt(startsOn);
  return `${fmt(startsOn)} to ${fmt(endsOn)}`;
};

async function get(path) {
  if (!SUPA || !KEY) return null;
  try {
    const r = await fetch(`${SUPA}/rest/v1/${path}`, {
      headers: { apikey: KEY, Authorization: `Bearer ${KEY}` }, signal: AbortSignal.timeout(2500),
    });
    return r.ok ? await r.json() : null;
  } catch { return null; }
}

async function describeEvent(slug, house) {
  if (!slug) return null;
  const rows = await get(
    `vault_events?slug=eq.${encodeURIComponent(slug)}&house=eq.${house}` +
    `&select=id,slug,title,blurb,kind,starts_on,ends_on,ongoing,open,hidden&limit=1`
  );
  const ev = rows && rows[0];
  if (!ev || ev.hidden) return null;

  return ev;
}

const PHOTO_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function describePhoto(id, eventId, house) {
  if (!PHOTO_ID.test(id)) return null;
  const rows = await get(`vault_photos?id=eq.${id}&event_id=eq.${encodeURIComponent(eventId)}&house=eq.${house}` +
    '&hidden=eq.false&removed_at=is.null&select=id,event_id,house,hidden,removed_at,storage,web_key,width,height&limit=1');
  const p = rows?.[0];
  if (!p || p.hidden || p.removed_at || p.event_id !== eventId || p.house !== house || !p.web_key) return null;
  const base = p.storage === 'r2' ? process.env.R2_PUBLIC_BASE : p.storage === 'supabase' && SUPA ? `${SUPA}/storage/v1/object/public/vault-media` : null;
  if (!base || !/^https:\/\//.test(base)) return null;
  const image = `${base.replace(/\/+$/, '')}/${p.web_key.split('/').map(encodeURIComponent).join('/')}`;
  // The existing web rendition is at most 1800px on its longest edge.
  const gif = /\.gif$/i.test(p.web_key);
  const scale = gif ? 1 : Math.min(1, 1800 / Math.max(p.width || 0, p.height || 0));
  return { id: p.id, image, type: gif ? 'image/gif' : 'image/jpeg', width: p.width > 0 ? Math.max(1, Math.round(p.width * scale)) : null,
    height: p.height > 0 ? Math.max(1, Math.round(p.height * scale)) : null };
}

export async function privateShareLink(req, res) {
  const token = String(req.query?.share || '');
  const info = await describePrivateShare(token);
  const copy = sharePreviewCopy(info);
  const validToken = /^[0-9a-f]{64}$/.test(token);
  const canonical = validToken ? `${SITE}/share/${token}` : `${SITE}/capsule-share/`;
  const dest = validToken ? `${SITE}/capsule-share/#${token}` : `${SITE}/capsule-share/`;
  const image = validToken ? `${SITE}/api/vault-og?share=${token}` : `${SITE}/api/vault-og?share=invalid`;
  const description = `${copy.detail} ${copy.quality}`;
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Robots-Tag', 'noindex, nofollow, noarchive');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.status(200).send(`<!doctype html><html lang="en"><head>
    <meta charset="UTF-8" /><meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>${esc(copy.title)} · ${esc(copy.brand)}</title>
    <meta name="robots" content="noindex, nofollow, noarchive" />
    <meta name="referrer" content="no-referrer" />
    <meta name="description" content="${esc(description)}" />
    <meta property="og:type" content="website" />
    <meta property="og:site_name" content="${esc(copy.brand)}" />
    <meta property="og:title" content="${esc(copy.title)} · Private Capsule Download" />
    <meta property="og:description" content="${esc(description)}" />
    <meta property="og:url" content="${esc(canonical)}" />
    <meta property="og:image" content="${esc(image)}" />
    <meta property="og:image:type" content="image/png" />
    <meta property="og:image:width" content="1200" /><meta property="og:image:height" content="630" />
    <meta property="og:image:alt" content="${esc(copy.title + '. ' + description)}" />
    <meta name="twitter:card" content="summary_large_image" />
    <meta name="twitter:title" content="${esc(copy.title)} · Private Capsule Download" />
    <meta name="twitter:description" content="${esc(description)}" />
    <meta name="twitter:image" content="${esc(image)}" />
    <meta http-equiv="refresh" content="0; url=${esc(dest)}" />
    <script>window.location.replace(${JSON.stringify(dest)});</script>
    </head><body><p>Opening your capsule download… <a href="${esc(dest)}">Continue</a></p></body></html>`);
}

export default async function handler(req, res) {
  if (req.query?.card === 'raffle-share') return raffleShareHandler(req, res);
  if (req.query?.share != null) return privateShareLink(req, res);
  const slug = String((req.query && req.query.slug) || '').trim();
  const V = VAULTS[String((req.query && req.query.vault) || '')] || VAULTS.amistad;
  const BASE = `${SITE}/${V.path}/`;
  const ev = await describeEvent(slug, V.house);
  const photoId = String(req.query?.photo || '').trim();
  const photo = ev && photoId ? await describePhoto(photoId, ev.id, V.house) : null;

  const day = !photoId && V.house === 'rcap' && ev?.slug === CHRISTMAS_WEEK_SLUG
    ? christmasDayForLink(req.query?.day) : undefined;
  const dayQuery = christmasDayQuery(day?.[0]);

  // Unknown slug still resolves to the vault rather than a dead end.
  const dest = ev ? `${BASE}#/e/${encodeURIComponent(ev.slug)}${photo ? `/p/${photo.id}` : ''}${dayQuery}` : BASE;
  const canonical = ev ? `${BASE}e/${encodeURIComponent(ev.slug)}${photo ? `/p/${photo.id}` : ''}${dayQuery}` : BASE;
  // A fragment is visible only to the visitor's browser. Query links also let
  // messaging apps see the day when they request the share card.
  const acceptsDayFragment = !photoId && !day && V.house === 'rcap' && ev?.slug === CHRISTMAS_WEEK_SLUG;
  const redirect = acceptsDayFragment
    ? `const dest = ${JSON.stringify(dest)};
       const days = ${JSON.stringify(CHRISTMAS_WEEK_DAYS.map(([, name]) => name.toLowerCase()))};
       const day = window.location.hash.slice(1).toLowerCase();
       window.location.replace(days.includes(day) ? dest + '?day=' + day : dest);`
    : `window.location.replace(${JSON.stringify(dest)});`;

  let title = V.name;
  let og = V.name;
  let desc = V.blurb;
  let img = V.img;
  let alt = `${V.name}. ${V.blurb}`;

  if (ev) {
    const date = ev.ongoing ? 'All year long' : when(ev.starts_on, ev.ends_on);
    og = V.og;
    title = `${ev.title} · ${V.name}`;
    alt = `${ev.title}, ${V.short}`;

    desc = [
      date ? `${date}.` : null,
      ev.open
        ? V.eventLine
        : 'A little piece of our year, kept together.',
    ].filter(Boolean).join(' ');

    const imageParams = new URLSearchParams({ title: ev.title, date, v: '6' });
    if (day) {
      og = `${ev.title}: ${day[1]}`;
      title = `${og} · ${V.name}`;
      desc = `See ${day[1]}'s photos from Four Days of Christmas in the RCAP Capsule.`;
      imageParams.set('title', og);
    }
    if (V.house !== 'amistad') imageParams.set('vault', V.house);
    if (!ev.open) imageParams.set('closed', '1');
    img = `${SITE}/api/vault-og?${imageParams}`;
  }

  if (photo) {
    og = `${ev.title} · ${V.short}`;
    desc = `A moment from ${ev.title}. Open this photo in ${V.name}.`;
    img = photo.image;
    alt = `Photo from ${ev.title}`;
  }

  const servicePreview = ev?.slug === 'service-project' && V.house === 'amistad' && !photoId;
  if (servicePreview) {
    img = `${SITE}/vault-previews/ami-service-project.jpg`;
    alt = 'Amistad families gathered for the Service Project';
  }
  const imageType = photo ? photo.type : servicePreview ? 'image/jpeg' : 'image/png';
  const imageHeight = photo ? photo.height : servicePreview ? 900 : 630;

  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  // Refresh event details and upload availability regularly.
  res.setHeader('Cache-Control', photoId ? 'no-store' : 'public, max-age=0, s-maxage=300, stale-while-revalidate=600');
  res.status(200).send(`<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <meta name="theme-color" content="${esc(V.theme)}" />
    <title>${esc(title)}</title>
    <meta name="robots" content="noindex, nofollow" />
    <meta name="description" content="${esc(desc)}" />
    <link rel="canonical" href="${esc(canonical)}" />

    <meta property="og:type" content="website" />
    <meta property="og:site_name" content="${esc(V.name)}" />
    <meta property="og:title" content="${esc(og)}" />
    <meta property="og:description" content="${esc(desc)}" />
    <meta property="og:url" content="${esc(canonical)}" />
    <meta property="og:image" content="${esc(img)}" />
    <meta property="og:image:type" content="${imageType}" />
    ${!photo || photo.width ? `<meta property="og:image:width" content="${photo ? photo.width : 1200}" />` : ''}
    ${!photo || photo.height ? `<meta property="og:image:height" content="${imageHeight}" />` : ''}
    <meta property="og:image:alt" content="${esc(alt)}" />

    <meta name="twitter:card" content="summary_large_image" />
    <meta name="twitter:title" content="${esc(og)}" />
    <meta name="twitter:description" content="${esc(desc)}" />
    <meta name="twitter:image" content="${esc(img)}" />

    ${acceptsDayFragment ? `<noscript><meta http-equiv="refresh" content="0; url=${esc(dest)}" /></noscript>`
      : `<meta http-equiv="refresh" content="0; url=${esc(dest)}" />`}
    <script>${redirect}</script>
    <style>
      body{margin:0;display:grid;place-items:center;min-height:100vh;background:${V.theme};
        color:#fff;font:600 16px/1.5 system-ui,sans-serif;text-align:center;padding:24px}
      a{color:#fff}
    </style>
  </head>
  <body>
    <p>Opening ${esc(V.name)}… <a href="${esc(dest)}">tap here</a> if nothing happens.</p>
  </body>
</html>`);
}
