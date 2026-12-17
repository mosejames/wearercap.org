// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
vi.mock('./config.js', async importOriginal => ({ ...await importOriginal(), IS_SCHOOL: true }));
vi.mock('./data.js', async importOriginal => ({
  ...await importOriginal(),
  listPhotos: vi.fn(async () => [
    {id:'first', owner:'a', uploaderName:'First family', width:600, height:900, likes:2, thumbKey:'one.jpg'},
    {id:'favorite', owner:'b', uploaderName:'Favorite family', width:900, height:600, likes:8, thumbKey:'two.jpg'},
    {id:'hidden', hidden:true, likes:99, thumbKey:'hidden.jpg'},
  ]),
  myLikes: async () => new Set(), commentCounts: async () => new Map(),
  houseBoard: async () => [{house:'amistad',photos:2,families:1}],
}));
vi.mock('./rewards.js', async importOriginal => ({
  ...await importOriginal(),
  rewardCall: vi.fn(async () => [
    {owner:'engaged',display_name:'Many likes',uploads:0,score:100},
    {owner:'small',display_name:'Small batch',uploads:1,score:90},
    {owner:'large',display_name:'Large batch',uploads:12,score:60},
    {owner:'tied',display_name:'Tied batch',uploads:12,score:60},
  ]),
}));
import { rewardCall } from './rewards.js';
import { SchoolGallery } from './App.jsx';
import { listPhotos } from './data.js';
it('opens the event gallery first and keeps house standings and ranked photos behind the leaderboard', async () => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  const host=document.createElement('div'); document.body.append(host); const root=createRoot(host);
  const onAdd=vi.fn();
  const event={id:'bingo',slug:'bingo-night',title:'Bingo Night',startsOn:'2026-09-15',endsOn:'2026-09-15',kind:'school',open:true,featured:true};
  try {
    await act(async()=>root.render(<SchoolGallery events={[event,{...event,id:'future',slug:'future',startsOn:'2026-10-01'}]} today="2026-09-16" onAdd={onAdd} showToast={vi.fn()} />));
    expect(listPhotos).toHaveBeenCalledWith('bingo');
    expect(host.querySelectorAll('.grid .tile')).toHaveLength(2);
    const arrange = host.querySelector('[aria-label="Arrange photos by"]');
    expect(arrange.value).toBe('time');
    await act(async () => { arrange.value = 'loved'; arrange.dispatchEvent(new Event('change', { bubbles: true })); });
    expect(host.querySelector('.grid .tile').getAttribute('aria-label')).toContain('Favorite family');
    expect(host.querySelector('.house-board')).toBeNull();
    expect(host.querySelector('.home-intro')).toBeNull();
    await act(async()=>host.querySelector('[aria-label="Add photos or videos"]').click());
    expect(onAdd).toHaveBeenCalledWith(event);
    await act(async()=>[...host.querySelectorAll('button')].find(b=>b.textContent==='Leaderboard').click());
    expect(host.querySelector('.house-board')).not.toBeNull();
    await act(async()=>[...host.querySelectorAll('button')].find(b=>b.textContent==='Most liked').click());
    const ranked=host.querySelectorAll('.sheet .tile');
    expect(ranked).toHaveLength(2);
    expect(ranked[0].getAttribute('aria-label')).toContain('Favorite family');
    expect(host.querySelectorAll('.event > .shell .tile')).toHaveLength(2);
    await act(async()=>[...host.querySelectorAll('button')].find(b=>b.textContent==='Contributors').click());
    expect(rewardCall).toHaveBeenCalledWith('vault_contributors', expect.objectContaining({p_event:'bingo'}));
    const contributors=host.querySelectorAll('.contributor-board li');
    expect(contributors).toHaveLength(3);
    expect(contributors[0].textContent).toContain('Large batch');
    expect([...contributors].map(r=>r.querySelector('.leader-rank').textContent)).toEqual(['1','1','2']);
    expect(contributors[0].querySelector('.leader-name').getAttribute('href')).toBe('#/person/large');
  } finally {await act(async()=>root.unmount());host.remove();}
});

it('offers bulk deletion to admins and selects only visible uploads', async () => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  const host=document.createElement('div'); document.body.append(host); const root=createRoot(host);
  const event={id:'bingo',slug:'bingo-night',title:'Bingo Night',startsOn:'2026-09-15',kind:'school',open:true};
  const button = text => [...host.querySelectorAll('button')].find(b=>b.textContent===text);
  try {
    await act(async()=>root.render(<SchoolGallery events={[event]} today="2026-09-16" canMove admin showToast={vi.fn()} refreshEvents={vi.fn()} />));
    await act(async()=>button('Select uploads').click());
    expect(button('Delete selected').disabled).toBe(true);
    await act(async()=>button('Select all (up to 500)').click());
    expect(host.querySelector('.move-toolbar').textContent).toContain('2 selected');
    await act(async()=>button('Delete selected').click());
    expect(host.querySelector('.sheet').textContent).toContain('Delete 2 selected uploads');
    await act(async()=>button('Cancel').click());
    expect(host.querySelector('.move-toolbar').textContent).toContain('2 selected');
    expect(button('Move selected')).toBeTruthy();
  } finally {await act(async()=>root.unmount());host.remove();}
});

it('refreshes incoming photos in date order but pauses during selection', async () => {
  vi.useFakeTimers();
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  const host = document.createElement('div'); document.body.append(host); const root = createRoot(host);
  const event = {id:'dates',slug:'dates',title:'Dates',startsOn:'2026-09-15',kind:'school',open:true};
  const late = {id:'late',owner:'a',uploaderName:'Late photo',takenAt:'2026-09-27T23:00:00Z',thumbKey:'late.jpg'};
  const early = {...late,id:'early',owner:'b',uploaderName:'Early photo',takenAt:'2026-09-27T22:00:00Z'};
  listPhotos.mockResolvedValueOnce([late]).mockResolvedValueOnce([late,early]);
  try {
    await act(async () => root.render(<SchoolGallery events={[event]} today="2026-09-16" canMove admin showToast={vi.fn()} />));
    await act(async () => vi.advanceTimersByTimeAsync(30000));
    expect(host.querySelector('.grid .tile').getAttribute('aria-label')).toContain('Early photo');
    await act(async () => [...host.querySelectorAll('button')].find(b => b.textContent === 'Select uploads').click());
    const calls = listPhotos.mock.calls.length;
    await act(async () => vi.advanceTimersByTimeAsync(60000));
    expect(listPhotos.mock.calls.length).toBe(calls);
  } finally { await act(async () => root.unmount()); host.remove(); vi.useRealTimers(); }
});

it('keeps Christmas week in one gallery and filters by the Eastern capture day, never upload day', async () => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  const event = { id:'week', slug:'four-days-of-christmas-2026-day-1', title:'Four Days of Christmas',
    startsOn:'2026-12-14', endsOn:'2026-12-17', kind:'school', open:true };
  const photo = (id, takenAt, createdAt, hidden = false) =>
    ({ id, takenAt, createdAt, hidden, owner:id, uploaderName:id, thumbKey:'test.jpg', likes:0 });
  listPhotos.mockResolvedValueOnce([
    photo('Monday fixture','2026-12-15T01:20:00Z','2026-12-16T15:00:00Z'),
    photo('Tuesday fixture','2026-12-15T16:00:00Z','2026-12-16T16:00:00Z'),
    photo('Undated fixture',null,'2026-12-15T16:00:00Z'),
    photo('Wednesday fixture','2026-12-16','2026-12-16T19:00:00Z'),
    photo('Hidden fixture','2026-12-17T15:00:00Z',null,true),
    photo('Outside fixture','2026-12-13T15:00:00Z',null),
  ]);
  const tab = label => [...host.querySelectorAll('[aria-label="Four Days of Christmas"] button')]
    .find(button => button.textContent.startsWith(label));
  const tiles = () => [...host.querySelectorAll('.grid .tile')];
  try {
    await act(async () => root.render(<SchoolGallery events={[event]} today="2026-12-16" initialGalleryDay="2026-12-16" showToast={vi.fn()} />));
    expect(tab('Wednesday').getAttribute('aria-pressed')).toBe('true');
    expect(tiles()).toHaveLength(1);
    expect(tiles()[0].getAttribute('aria-label')).toContain('Wednesday fixture');
    const originalClipboard = Object.getOwnPropertyDescriptor(navigator, 'clipboard');
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { configurable:true, value:{ writeText } });
    try {
      await act(async () => [...host.querySelectorAll('button')].find(b => b.textContent.includes('Copy Wednesday link')).click());
      expect(writeText).toHaveBeenCalledWith(expect.stringMatching(/\/e\/four-days-of-christmas-2026-day-1\?day=wednesday$/));
    } finally {
      if (originalClipboard) Object.defineProperty(navigator, 'clipboard', originalClipboard);
      else delete navigator.clipboard;
    }
    await act(async () => tab('All days').click());
    expect(tiles()).toHaveLength(5);
    for (const [day, classes] of [['Monday','2030 & 2031'],['Tuesday','2029'],['Wednesday','2028']]) {
      expect(tab(day).textContent).toContain(classes);
      await act(async () => tab(day).click());
      expect(tab(day).getAttribute('aria-pressed')).toBe('true');
      expect(tiles()).toHaveLength(1);
      expect(tiles()[0].getAttribute('aria-label')).toContain(day + ' fixture');
    }
    expect(tab('Thursday').textContent).toContain('2027');
    await act(async () => tab('Thursday').click());
    expect(tiles()).toHaveLength(0);
    expect(host.textContent).toContain('No photos for this day yet.');
    await act(async () => tab('All days').click());
    expect(tiles()).toHaveLength(5);
  } finally {
    await act(async () => root.unmount());
    host.remove();
  }
});
