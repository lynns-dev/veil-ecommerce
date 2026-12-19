// The cutoff and arrival days use the shopper's local calendar, not elapsed
// 24-hour chunks: a change to/from daylight time must not shift 3:00 a.m.
const LOWER_48_AND_DC = new Set('AL AZ AR CA CO CT DE DC FL GA ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NY NC ND OH OK OR PA RI SC SD TN TX UT VT VA WA WV WI WY'.split(' '));
const dateLabel = new Intl.DateTimeFormat('en-US', { weekday: 'long', month: 'short', day: 'numeric' });

export function standardDeliveryEligible(state) {
  return LOWER_48_AND_DC.has(state);
}

export function standardDeliveryWindow(now) {
  const cutoff = new Date(now);
  cutoff.setHours(3, 0, 0, 0);
  if (now >= cutoff) cutoff.setDate(cutoff.getDate() + 1);
  const addDays = days => {
    const day = new Date(cutoff);
    day.setDate(day.getDate() + days);
    return day;
  };
  const minutes = Math.ceil((cutoff.getTime() - now.getTime()) / 60000);
  const hours = Math.floor(minutes / 60);
  const left = minutes % 60;
  const countdown = [
    hours && (hours + ' hour' + (hours === 1 ? '' : 's')),
    left && (left + ' minute' + (left === 1 ? '' : 's')),
  ].filter(Boolean).join(' and ');
  return { start: dateLabel.format(addDays(4)), end: dateLabel.format(addDays(7)), countdown };
}
