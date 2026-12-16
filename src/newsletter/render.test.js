import { describe, expect, it } from 'vitest';
import { renderEmail, renderDocument, plainText, inline, safeUrl, styleCheck, fixDashes, template, newBlock, suggestSlug, slugify, gmailComposeUrl, DEFAULT_BCC } from './render.js';

describe('newsletter text', () => {
  it('escapes markup and keeps only safe links', () => {
    expect(inline('<script>alert(1)</script>')).not.toContain('<script>');
    expect(inline('[RSVP](wearercap.org/karaoke)')).toContain('href="https://wearercap.org/karaoke"');
    expect(inline('[bad](javascript:void)')).toBe('bad');
    expect(inline('[bad](javascript:alert(1))')).not.toContain('href');
    expect(inline('**Five to seven**')).toBe('<strong>Five to seven</strong>');
  });
  it('normalizes links people type', () => {
    expect(safeUrl('/newsletter')).toBe('https://wearercap.org/newsletter');
    expect(safeUrl('signupgenius.com/go/abc')).toBe('https://signupgenius.com/go/abc');
    expect(safeUrl('mailto:rcaparents@ronclarkacademy.com')).toBe('mailto:rcaparents@ronclarkacademy.com');
    expect(safeUrl('data:text/html,hi')).toBe('');
  });
});

describe('email rendering', () => {
  const issue = () => ({
    ...template('full', '2026-10-25'),
    subject: 'This week', headline: 'This is how\nwe do it.', body: 'First.\n\nSecond with [a link](https://example.com).',
    blocks: [
      { ...newBlock('story'), heading: 'Before we sing, we serve.', body: 'EXP is back.', button: { label: 'Sign up', url: 'signupgenius.com/x' } },
      { ...newBlock('quote'), quote: 'We have feet, not roots.', by: 'A 7th grader' },
      { ...newBlock('dates'), items: [{ id: '1', when: 'Nov 5', what: 'RCA EXP', detail: 'Volunteers needed', url: '' }] },
      newBlock('photo'),
    ],
  });
  it('builds the email from tables with inline styles only', () => {
    const html = renderEmail(issue());
    expect(html).toContain('<table role="presentation"');
    expect(html).not.toMatch(/<style|class=|<script/);
    expect(html).toContain('we-are-rcap-logo.png');
    expect(html).toContain('This is how<br>we do it.');
    expect(html).toContain('https://signupgenius.com/x');
    expect(html).toContain('We have feet, not roots.');
    expect(html).toContain('RCA EXP');
  });
  it('skips empty sections instead of leaving gaps', () => {
    const html = renderEmail({ ...template('quick', '2026-10-25'), blocks: [newBlock('dates'), newBlock('photo'), newBlock('quote')] });
    expect(html).not.toContain('Coming up.');
    expect(html).not.toContain('<img src=""');
  });
  it('tags parts for tap-to-edit only in the builder preview', () => {
    const c = issue();
    expect(renderEmail(c)).not.toContain('data-nb');
    const marked = renderEmail(c, { mark: true });
    expect(marked).toContain('data-nb="opening"');
    expect(marked).toContain('data-nb="closing"');
    for (const b of c.blocks.slice(0, 3)) expect(marked).toContain(`data-nb="block:${b.id}"`);
    expect(marked).not.toContain(`data-nb="block:${c.blocks[3].id}"`);
  });

  it('adds a web link only when one exists', () => {
    expect(renderEmail(issue())).not.toContain('VIEW ON THE WEB');
    expect(renderEmail(issue(), { webUrl: 'https://wearercap.org/newsletter/oct-25' })).toContain('VIEW ON THE WEB');
  });
  it('produces a full document and a readable plain-text twin', () => {
    expect(renderDocument(issue())).toMatch(/^<!doctype html>/);
    const text = plainText(issue());
    expect(text).toContain('Sign up: https://signupgenius.com/x');
    expect(text).toContain('Nov 5: RCA EXP');
    expect(text).not.toContain('<');
  });
  it('writes no em dashes into either template', () => {
    for (const f of ['quick', 'full']) expect(JSON.stringify(template(f, '2026-10-25'))).not.toMatch(/—/);
  });
});

describe('house style check', () => {
  it('flags dashes, exclamation points, missing alt text and unnamed quotes', () => {
    const c = { ...template('full', '2026-10-25'), subject: 'Hi!', headline: 'Big news — really', body: 'Come out!',
      blocks: [{ ...newBlock('photo'), image: { url: 'https://x.com/a.jpg', alt: '' } }, { ...newBlock('quote'), quote: 'We are blessed.' }] };
    const kinds = styleCheck(c).map((n) => n.kind);
    expect(kinds).toEqual(expect.arrayContaining(['dash', 'bang', 'alt', 'quote']));
    expect(styleCheck(c).filter((n) => n.kind === 'bang').map((n) => n.field)).not.toContain('Subject');
  });
  it('fixes dashes without touching links', () => {
    const c = fixDashes({ headline: 'One night — one room', body: '5–7 p.m.', button: { url: 'https://a.com/x--y' } });
    expect(c.headline).toBe('One night, one room');
    expect(c.body).toBe('5 to 7 p.m.');
    expect(c.button.url).toBe('https://a.com/x--y');
  });
});

describe('web addresses', () => {
  it('opens Gmail compose in the RCAP account with subject and hidden recipients', () => {
    const url = new URL(gmailComposeUrl({ subject: 'Ready, set, treat.' }));
    expect(url.hostname).toBe('mail.google.com');
    expect(url.searchParams.get('authuser')).toBe('rcaparents@ronclarkacademy.com');
    expect(url.searchParams.get('su')).toBe('Ready, set, treat.');
    expect(url.searchParams.get('bcc')).toBe(DEFAULT_BCC.replace(/\s+/g, ''));
    expect(url.searchParams.get('bcc')).toContain('rcap2031@ronclarkacademy.com');
    expect(new URL(gmailComposeUrl({ subject: 'x', bcc: 'a@b.com, c@d.com' })).searchParams.get('bcc')).toBe('a@b.com,c@d.com');
  });
  it('suggests a readable slug', () => {
    expect(suggestSlug({ headline: 'This is how we do it.' }, '2026-10-25')).toBe('october-25-this-is-how-we-do');
    expect(slugify('R&B Karaoke Night!')).toBe('r-and-b-karaoke-night');
  });
});

describe('photo spotlight frames',()=>{
 it('renders an optional navy/gold frame around the existing photo with escaped labels',()=>{
  const c={blocks:[{id:'spotlight',type:'story',image:{url:'https://example.org/existing.jpg',alt:'Existing photo',frame:{title:'Week 2 Raffle Star',caption:'Fable S. · Guest announcer <script>'}}}]};
  const html=renderDocument(c);expect(html).toContain('Week 2 Raffle Star');expect(html).toContain('border:3px solid #d6b461');expect(html).toContain('Fable S. · Guest announcer &lt;script&gt;');expect(html).not.toContain('<script>');expect(html.match(/src="https:\/\/example.org\/existing.jpg"/g)).toHaveLength(1);
 });
 it('leaves ordinary photo presentation unchanged when no frame is selected',()=>{
  const html=renderDocument({blocks:[{id:'plain',type:'photo',image:{url:'https://example.org/plain.jpg',alt:'Plain'}}]});expect(html).toContain('plain.jpg');expect(html).not.toContain('border:3px solid #d6b461');
 });
});

it('renders a native navy invitation with readable copy and working actions', () => {
 const html=renderEmail({subject:'Meeting',blocks:[{id:'meeting',type:'story',tone:'navy',kicker:'NOVEMBER 16',heading:'General meeting & live drawing',body:'Join our **RCAP family**. [Watch online](https://example.org/live)',actionStyle:'solid',button:{label:'Join us',url:'https://example.org/join'}}]});
 expect(html).toContain('background:#1a2a56;');
 expect(html).toContain('color:#faf4ea;');
 expect(html).toContain('color:#f5d783;font-weight:700;text-decoration:underline;');
 expect(html).toContain('href="https://example.org/join"');
 expect(html).toContain('background:#f7a81c;');
 expect(html).toContain('<strong>RCAP family</strong>');
 expect(html).not.toContain('rcap-nov16-meeting-og.png');
});

describe('Chicken & Cheer one-issue styling', () => {
  const issueId = '264ee33d-9e31-47e4-9b80-bb16b4148a15';
  const content = { subject: 'Day 3', kicker: 'DAY 3', headline: 'Chicken & Cheer', body: 'Visit [the vault](https://wearercap.org/rcap-capsule/).', blocks: [] };
  it('keeps the editable opening and lets the full-bleed GIF carry the title', () => {
    const result = renderDocument(content, { issueId, mark: true });
    expect(result).toContain('data-nb="opening"');
    expect(result).toMatch(/padding:0;background:#000000;"><img[^>]+header\.gif[^>]+width="640"/);
    expect(result).not.toContain('<h1');
    expect(result).not.toContain('>DAY 3<');
    expect(result).toContain('background:#111111');
    expect(result).toContain('/chicken-and-cheer/masthead.png');
    expect(result).toContain('/chicken-and-cheer/footer.png');
    expect(result).toContain('background:#000000');
    expect(result).toContain('background:#ffffff');
    expect(result).not.toMatch(/#1a2a56|#faf4ea/);
    expect(result).toContain('href="https://wearercap.org/rcap-capsule/"');
    expect(renderEmail(content, { issueId })).toContain('header.gif');
  });
  it('does not apply even to an identical copy in another issue', () => {
    const defaultResult = renderDocument(content);
    expect(renderDocument(content, { issueId: 'another-issue' })).toBe(defaultResult);
    expect(defaultResult).toContain('#1a2a56');
    expect(defaultResult).toContain('>DAY 3<');
    expect(defaultResult).toContain('#faf4ea');
    expect(defaultResult).not.toContain('/chicken-and-cheer/');
  });
});


it('adds linked photo and CD artwork only to the Chicken & Cheer issue', () => {
  const vault = 'https://wearercap.org/rcap-capsule/e/four-days-of-christmas-2026-day-1';
  const spotify = 'https://open.spotify.com/playlist/0OYoiykdaKXvbsZ9PcU5CO';
  const body = `[Watch today's photos come in](${vault}) and see the whole week. Want to listen along? [Play on Spotify](${spotify}).`;
  const result = renderEmail({ body }, { issueId: '264ee33d-9e31-47e4-9b80-bb16b4148a15' });
  expect(result).toMatch(/href="https:\/\/wearercap\.org\/rcap-capsule[^>]+><img[^>]+photo-badge\.png/);
  expect(result).toMatch(/href="https:\/\/open\.spotify\.com\/playlist[^>]+><img[^>]+playlist-mixtape\.jpg/);
  expect(result).toContain('Play on Spotify</span></a>');
  expect(result).toContain('spotify-mark.png');
  expect(result).toContain('font-size:17px;line-height:1.35');
  expect(renderEmail({ body })).not.toMatch(/photo-badge|playlist-mixtape/);
});

it('puts the dated GOAL reminder in a dotted box after the signature only in Chicken & Cheer', () => {
  const c = {signer: 'Class of 2028 Parents', role: 'We Are RCAP'};
  const output = renderEmail(c, {issueId:'264ee33d-9e31-47e4-9b80-bb16b4148a15'});
  expect(output).toContain('border:2px dotted');
  expect(output).toContain('<strong>December 30, 2026</strong>');
  expect(output).toContain('href="https://www.goalscholarship.org/for_donors/"');
  expect(output.indexOf('Class of 2028 Parents')).toBeLessThan(output.indexOf('And remember'));
  expect(output.indexOf('And remember')).toBeLessThan(output.indexOf('/footer.png'));
  expect(renderEmail(c, {issueId:'other'})).not.toContain('Georgia GOAL');
});


it('uses the approved Spotify link wording in the Chicken & Cheer issue', () => {
  const body = '[Play the Four Days of Christmas playlist on Spotify](https://open.spotify.com/playlist/0OYoiykdaKXvbsZ9PcU5CO).';
  const output = renderEmail({body}, {issueId:'264ee33d-9e31-47e4-9b80-bb16b4148a15'});
  expect(output).toContain('Play the Chicken &amp; Cheer: Four Days of Christmas playlist on Spotify');
  expect(renderEmail({body}, {issueId:'other'})).toContain('Play the Four Days of Christmas playlist on Spotify');
});
