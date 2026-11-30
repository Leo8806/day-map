const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

/** "1:05" or "1:05 PM" in the device's local time. */
export function clock(date: Date, withPeriod = true) {
  const hours = date.getHours();
  const minutes = date.getMinutes().toString().padStart(2, '0');
  const hour12 = hours % 12 === 0 ? 12 : hours % 12;
  return withPeriod ? `${hour12}:${minutes} ${hours < 12 ? 'AM' : 'PM'}` : `${hour12}:${minutes}`;
}

/** "Today · 12:30–1:15 PM", "Tomorrow · ...", or "Thu · ..." for an ISO time range. */
export function timeRange(startIso: string, endIso: string) {
  const start = new Date(startIso);
  const end = new Date(endIso);
  const today = new Date();
  const tomorrow = new Date(today);
  tomorrow.setDate(today.getDate() + 1);
  const sameDay = (a: Date, b: Date) => a.toDateString() === b.toDateString();
  const day = sameDay(start, today) ? 'Today' : sameDay(start, tomorrow) ? 'Tomorrow' : DAYS[start.getDay()];
  const samePeriod = start.getHours() < 12 === end.getHours() < 12;
  return `${day} · ${clock(start, !samePeriod)}–${clock(end)}`;
}

/** "just now", "5 min ago", "3 hr ago", or a date. */
export function ago(iso: string) {
  const minutes = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes} min ago`;
  if (minutes < 24 * 60) return `${Math.round(minutes / 60)} hr ago`;
  return new Date(iso).toDateString();
}
