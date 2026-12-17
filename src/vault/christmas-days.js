// Day links are views of the same existing RCAP Capsule gallery.
export const CHRISTMAS_WEEK_SLUG = 'four-days-of-christmas-2026-day-1';
export const CHRISTMAS_WEEK_DAYS = [
  ['2026-12-14', 'Monday', 'Classes of 2030 & 2031'],
  ['2026-12-15', 'Tuesday', 'Class of 2029'],
  ['2026-12-16', 'Wednesday', 'Class of 2028'],
  ['2026-12-17', 'Thursday', 'Class of 2027'],
];

export const christmasDayForLink = (value) => CHRISTMAS_WEEK_DAYS
  .find(([, name]) => name.toLowerCase() === String(value || '').toLowerCase());

export function christmasDayQuery(date) {
  const day = CHRISTMAS_WEEK_DAYS.find(([key]) => key === date);
  return day ? `?day=${day[1].toLowerCase()}` : '';
}
