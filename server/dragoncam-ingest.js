// ---------------------------------------------------------------------------
// Dragon Cam ingest: RCA game selfie wall (dragoncam.school.pics) → RCAP Capsule.
//
// Dragon Cam's database posts one signed message per upload (and one per
// deletion). This mirrors the Snappic booth flow in api/booth-ingest.js:
// same booth contributor account, same three renditions, same vault-sign
// gate, same open-album rules. Routed as /api/booth-ingest?source=dragoncam.
//
// Body: { payload: "<json string>", sig: "<hex hmac-sha256 of payload>" }
// payload: { action: "add"|"remove", id, path, name, message, badges, album, ts }
//
// Env: DRAGONCAM_WEBHOOK_SECRET, plus the booth env booth-ingest already uses
//      (SUPABASE_BOOTH_PHONE, SUPABASE_BOOTH_PASSWORD, Supabase pair, R2 via vault-sign).
//
// Idempotency: the vault photo id is a UUID v5 of the Dragon Cam photo id, so
// Dragon Cam's retry sweep can resend freely without double posting.
// ---------------------------------------------------------------------------

import crypto from 'node:crypto';
import sharp from 'sharp';
import { createBoothTokenProvider } from '../api/booth-ingest.js';

const SUPABASE_URL = (process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL || '').replace(/\/+$/, '');
const ANON_KEY = process.env.VITE_SUPABASE_ANON_KEY || process.env.SUPABASE_ANON_KEY || '';
const SECRET = process.env.DRAGONCAM_WEBHOOK_SECRET || '';
const BOOTH_PHONE = process.env.SUPABASE_BOOTH_PHONE || '';
const BOOTH_PASSWORD = process.env.SUPABASE_BOOTH_PASSWORD || '';

// Only ever download from Dragon Cam's own public bucket.
const MEDIA_BASE = 'https://qeunwzcjmookzxqoxbfo.supabase.co/storage/v1/object/public/fan-cam/';
const HOUSE = 'rcap';
const WEB_MAX = 1800;
const THUMB_MAX = 560;
const MAX_BYTES = 20 * 1024 * 1024;
const RCA_HOUSES = { Altruismo: 'altruismo', Amistad: 'amistad', Isibindi: 'isibindi', 'Rêveur': 'reveur' };

/** Deterministic vault photo id from the Dragon Cam photo id. UUID v5. */
export function vaultIdFor(dragonId) {
  const ns = Buffer.from('6ba7b8109dad11d180b400c04fd430c8', 'hex');
  const digest = crypto.createHash('sha1').update(ns).update(`dragoncam:${dragonId}`).digest();
  digest[6] = (digest[6] & 0x0f) | 0x50;
  digest[8] = (digest[8] & 0x3f) | 0x80;
  const h = digest.toString('hex');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20, 32)}`;
}

export function verify(payload, sig, secret = SECRET) {
  if (!secret || typeof payload !== 'string' || typeof sig !== 'string' || !/^[0-9a-f]{64}$/i.test(sig)) return false;
  const mac = crypto.createHmac('sha256', secret).update(payload).digest();
  const got = Buffer.from(sig, 'hex');
  return got.length === mac.length && crypto.timingSafeEqual(got, mac);
}

/** Caption for the vault: name, shout-out and patches, kept under 280 chars. */
export function captionFor({ name, message, badges }) {
  const parts = [];
  const who = String(name || '').trim();
  const say = String(message || '').trim();
  if (who && say) parts.push(`${who}: ${say}`); else if (who || say) parts.push(who || say);
  const list = Array.isArray(badges) ? badges.filter((b) => typeof b === 'string').slice(0, 12) : [];
  if (list.length) parts.push(list.join(', '));
  parts.push('via Dragon Cam');
  return parts.join(' · ').slice(0, 280);
}

export function houseFor(badges) {
  const list = Array.isArray(badges) ? badges : [];
  const found = list.map((b) => RCA_HOUSES[b]).filter(Boolean);
  return found.length === 1 ? found[0] : null;
}

// Created on first use, so the import cycle with booth-ingest never touches it early.
let tokenProvider = null;
const boothToken = () => (tokenProvider ||= createBoothTokenProvider({ url: SUPABASE_URL, key: ANON_KEY, phone: BOOTH_PHONE, password: BOOTH_PASSWORD }))();

function rest(path, token, init = {}) {
  return fetch(`${SUPABASE_URL}/rest/v1/${path}`, {
    ...init,
    headers: {
      apikey: ANON_KEY,
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      'Content-Type': 'application/json',
      ...(init.headers || {}),
    },
  });
}

async function readJson(req) {
  if (req.body && typeof req.body === 'object' && !Buffer.isBuffer(req.body)) return req.body;
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}

async function findAlbum(slug) {
  const today = new Date().toLocaleDateString('en-CA', { timeZone: 'America/New_York' });
  const filter = slug ? `slug=eq.${encodeURIComponent(slug)}` : `starts_on=eq.${today}`;
  const r = await rest(`vault_events?house=eq.${HOUSE}&open=eq.true&hidden=eq.false&${filter}&select=id,slug,title`);
  if (!r.ok) throw new Error(`album lookup failed (${r.status})`);
  const rows = await r.json();
  return rows.length === 1 ? rows[0] : null;
}

export default async function dragoncamIngest(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') { res.setHeader('Allow', 'POST'); return res.status(405).json({ error: 'Method not allowed' }); }
  if (!SUPABASE_URL || !ANON_KEY || !SECRET || !BOOTH_PHONE || !BOOTH_PASSWORD) {
    console.error('dragoncam-ingest: missing env');
    return res.status(500).json({ error: 'Ingest not configured' });
  }

  let body;
  try { body = await readJson(req); } catch { return res.status(400).json({ error: 'Bad body' }); }
  if (!verify(body?.payload, body?.sig)) return res.status(401).json({ error: 'Bad signature' });

  let p;
  try { p = JSON.parse(body.payload); } catch { return res.status(400).json({ error: 'Bad payload' }); }
  if (!/^[0-9a-f-]{36}$/i.test(p?.id || '')) return res.status(400).json({ error: 'Bad id' });
  const photoId = vaultIdFor(p.id);
  const base = `https://${req.headers.host}`;

  try {
    if (p.action === 'remove') {
      const exists = await rest(`vault_photos?id=eq.${photoId}&select=id`);
      if (!exists.ok || !(await exists.json()).length) return res.status(200).json({ ok: true, skipped: 'not-in-vault' });
      const token = await boothToken();
      const r = await fetch(`${base}/api/vault-remove`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ id: photoId }),
      });
      if (!r.ok) throw new Error(`remove failed (${r.status})`);
      return res.status(200).json({ ok: true, removed: photoId });
    }

    if (p.action !== 'add') return res.status(400).json({ error: 'Bad action' });
    if (!/^[a-z0-9-]+\/[0-9a-f-]{36}\.jpg$/i.test(p.path || '')) return res.status(400).json({ error: 'Bad path' });

    // 1. Idempotency.
    const dup = await rest(`vault_photos?id=eq.${photoId}&select=id`);
    if (dup.ok && (await dup.json()).length) return res.status(200).json({ ok: true, duplicate: true, photoId });

    // 2. Album: the one Dragon Cam names, or today's single open RCAP album.
    const event = await findAlbum(typeof p.album === 'string' && /^[a-z0-9-]{1,80}$/.test(p.album) ? p.album : null);
    if (!event) return res.status(200).json({ ok: false, skipped: 'no-open-album' });

    // 3. The photo, only from Dragon Cam's bucket.
    const r = await fetch(MEDIA_BASE + p.path, { signal: AbortSignal.timeout(12_000) });
    if (!r.ok) return res.status(200).json({ ok: false, skipped: `download:${r.status}` });
    const buf = Buffer.from(await r.arrayBuffer());
    if (buf.length > MAX_BYTES) return res.status(200).json({ ok: false, skipped: 'too-big' });
    const meta = await sharp(buf).metadata();
    const web = await sharp(buf).rotate().resize({ width: WEB_MAX, height: WEB_MAX, fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 82 }).toBuffer();
    const thumb = await sharp(buf).rotate().resize({ width: THUMB_MAX, height: THUMB_MAX, fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 80 }).toBuffer();

    // 4. Booth identity, then the same signing gate the browser uses.
    const token = await boothToken();
    const actorRes = await rest('rpc/vault_actor', token, { method: 'POST', body: '{}' });
    if (!actorRes.ok) throw new Error('booth account cannot upload');
    const owner = await actorRes.json();
    if (!owner) throw new Error('booth account cannot upload');

    const signRes = await fetch(`${base}/api/vault-sign`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ house: HOUSE, eventSlug: event.slug, files: [{ id: photoId, ext: 'jpg', contentType: 'image/jpeg' }] }),
    });
    if (!signRes.ok) {
      const t = await signRes.text().catch(() => '');
      console.error('dragoncam-ingest: sign failed', signRes.status, t.slice(0, 200));
      return res.status(200).json({ ok: false, skipped: `sign:${signRes.status}` });
    }
    const { mode, items } = await signRes.json();
    const item = (items || [])[0];
    if (mode !== 'r2' || !item?.urls) throw new Error(`unexpected storage mode: ${mode}`);

    // 5. Three renditions.
    await Promise.all([
      [item.urls.orig, buf], [item.urls.web, web], [item.urls.thumb, thumb],
    ].map(async ([url, data]) => {
      const put = await fetch(url, { method: 'PUT', headers: { 'Content-Type': 'image/jpeg' }, body: data });
      if (!put.ok) throw new Error(`put failed (${put.status})`);
    }));

    // 6. The photo row.
    const row = {
      id: photoId,
      event_id: event.id,
      house: HOUSE,
      owner,
      uploader_name: 'Dragon Cam',
      storage: mode,
      key: item.keys.orig,
      web_key: item.keys.web,
      thumb_key: item.keys.thumb,
      width: meta.width || null,
      height: meta.height || null,
      bytes: buf.length,
      content_type: 'image/jpeg',
      taken_at: p.ts ? new Date(p.ts).toISOString() : new Date().toISOString(),
      caption: captionFor(p),
    };
    const house = houseFor(p.badges);
    if (house) row.rca_house = house;
    const ins = await rest('vault_photos', token, { method: 'POST', headers: { Prefer: 'return=minimal' }, body: JSON.stringify(row) });
    if (!ins.ok) {
      const t = await ins.text().catch(() => '');
      throw new Error(`insert failed (${ins.status}): ${t.slice(0, 200)}`);
    }
    console.log(`dragoncam-ingest: ${p.id} → ${event.slug} as ${photoId}`);
    return res.status(200).json({ ok: true, photoId, album: event.slug });
  } catch (e) {
    console.error('dragoncam-ingest: failed', e?.message || e);
    return res.status(500).json({ ok: false, error: 'ingest failed' });
  }
}
