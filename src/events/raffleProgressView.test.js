// @vitest-environment jsdom
import {beforeEach,expect,it,vi} from 'vitest';
import fs from 'node:fs';
const page=slug=>fs.readFileSync(`events/2026/fall-raffle/results/${slug}/index.html`,'utf8');
const load=html=>{const doc=new DOMParser().parseFromString(html,'text/html');document.documentElement.replaceWith(document.importNode(doc.documentElement,true));};
beforeEach(()=>{vi.resetModules();});
it('shows one week on its own page and links to the overall page',async()=>{
 load(page('week-3'));
 history.replaceState({},'', '/events/2026/fall-raffle/results/week-3/');
 await import('./raffle-results-page.js');
 expect(document.querySelector('[data-rr="raised-label"]').textContent).toBe('Raised this week');
 expect(document.querySelector('[data-rr="raised"]').textContent).toBe('$3,030');
 expect(document.querySelector('[data-rr="raised-overall-link"]').getAttribute('href')).toBe('/events/2026/fall-raffle/results/overall/#raised-progress');
 expect(document.querySelector('.rf-pages a[aria-current="page"]').textContent).toBe('Week 3');
});
it('shows overall progress on its own page with a link back to the week',async()=>{
 load(page('overall'));
 history.replaceState({},'', '/events/2026/fall-raffle/results/overall/');
 await import('./raffle-results-page.js');
 expect(document.querySelector('[data-rr="raised-label"]').textContent).toBe('Raised overall');
 expect(document.querySelector('[data-rr="raised"]').textContent).toBe('$9,746');
 expect(document.querySelector('[data-rr="raised-week-link"]').getAttribute('href')).toBe('/events/2026/fall-raffle/results/week-3/#raised-progress');
 expect(document.querySelector('[data-rr="raised-overall-link"]').getAttribute('aria-current')).toBe('page');
});
it('gives each earlier week its own page',async()=>{
 load(page('week-1'));
 await import('./raffle-results-page.js');
 expect(document.querySelector('[data-rr="raised"]').textContent).toBe('$3,226');
 const links=[...document.querySelectorAll('[data-rr="history"] a')].map(a=>a.getAttribute('href'));
 expect(links).toEqual(['/events/2026/fall-raffle/results/week-3/','/events/2026/fall-raffle/results/week-2/','/events/2026/fall-raffle/results/week-1/']);
});
it('keeps the final results page free of weekly views and forwards old links',()=>{
 const html=fs.readFileSync('events/2026/fall-raffle/results/index.html','utf8');
 expect(html).not.toContain('raffle-results-page.js');
 expect(html).toContain('/events/2026/fall-raffle/results/week-2/');
 expect(html).toMatch(/"2026-11-01":"week-2"/);
});
