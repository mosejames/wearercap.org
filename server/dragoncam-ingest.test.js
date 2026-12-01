import crypto from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { captionFor, houseFor, vaultIdFor, verify } from './dragoncam-ingest.js';

describe('dragoncam ingest', () => {
  it('signs and verifies the payload string', () => {
    const payload = JSON.stringify({ action: 'add', id: '5d8fd5d5-50c6-441b-8bd2-a997f72ee2cb' });
    const sig = crypto.createHmac('sha256', 'shh').update(payload).digest('hex');
    expect(verify(payload, sig, 'shh')).toBe(true);
    expect(verify(payload + ' ', sig, 'shh')).toBe(false);
    expect(verify(payload, sig, 'other')).toBe(false);
    expect(verify(payload, 'zz', 'shh')).toBe(false);
  });

  it('maps a Dragon Cam id to a stable UUID v5', () => {
    const a = vaultIdFor('5d8fd5d5-50c6-441b-8bd2-a997f72ee2cb');
    expect(a).toBe(vaultIdFor('5d8fd5d5-50c6-441b-8bd2-a997f72ee2cb'));
    expect(a).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(a).not.toBe(vaultIdFor('bae2792c-a957-40af-820a-30237acbb4c5'));
  });

  it('builds a short caption with patches', () => {
    expect(captionFor({ name: 'Mose', message: 'Go Dragons', badges: ['Amistad', 'Class of 2028'] }))
      .toBe('Mose: Go Dragons · Amistad, Class of 2028 · via Dragon Cam');
    expect(captionFor({})).toBe('via Dragon Cam');
    expect(captionFor({ message: 'x'.repeat(400) }).length).toBeLessThanOrEqual(280);
  });

  it('stamps an RCA house only when exactly one house patch is picked', () => {
    expect(houseFor(['Rêveur', 'Alumni'])).toBe('reveur');
    expect(houseFor(['Amistad', 'Isibindi'])).toBe(null);
    expect(houseFor([])).toBe(null);
  });
});
