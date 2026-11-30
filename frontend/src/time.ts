const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const CAMPUS_ZONE = 'America/New_York';

type CampusParts = { year: string; month: string; day: string; hour: string; minute: string; second: string };

export function campusParts(date: Date): CampusParts {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: CAMPUS_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(date);
  const read = (type: string) => parts.find((part) => part.type === type)?.value ?? '00';
  return {
    year: read('year'),
    month: read('month'),
    day: read('day'),
    hour: read('hour') === '24' ? '00' : read('hour'),
    minute: read('minute'),
    second: read('second'),
  };
}

/** ISO time with the Philadelphia offset, for API query parameters. */
export function campusStamp(date: Date) {
  const part = campusParts(date);
  const asUtc = Date.UTC(+part.year, +part.month - 1, +part.day, +part.hour, +part.minute, +part.second);
  const offsetMinutes = Math.round((asUtc - date.getTime()) / 60000);
  const sign = offsetMinutes >= 0 ? '+' : '-';
  const absolute = Math.abs(offsetMinutes);
  const hours = String(Math.floor(absolute / 60)).padStart(2, '0');
  const minutes = String(absolute % 60).padStart(2, '0');
  return `${part.year}-${part.month}-${part.day}T${part.hour}:${part.minute}:${part.second}${sign}${hours}:${minutes}`;
}

export function startOfCampusDayStamp(now = new Date()) {
  const part = campusParts(now);
  const secondsIntoDay = +part.hour * 3600 + +part.minute * 60 + +part.second;
  return campusStamp(new Date(now.getTime() - secondsIntoDay * 1000));
}

export function endOfCampusDayStamp(now = new Date()) {
  const part = campusParts(now);
  const secondsIntoDay = +part.hour * 3600 + +part.minute * 60 + +part.second;
  return campusStamp(new Date(now.getTime() + (24 * 3600 - 1 - secondsIntoDay) * 1000));
}

export function campusWeekday(date = new Date()) {
  return new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', weekday: 'long' }).format(date);
}

/** "12:30 PM" in Philadelphia. */
export function campusClock(iso: string) {
  const part = campusParts(new Date(iso));
  const hour = +part.hour;
  const face = hour % 12 === 0 ? 12 : hour % 12;
  return `${face}:${part.minute} ${hour < 12 ? 'AM' : 'PM'}`;
}

/** "12:30–1:15 PM" in Philadelphia. The start drops AM/PM when both times share it. */
export function campusRange(startIso: string, endIso: string) {
  const start = campusParts(new Date(startIso));
  const end = campusParts(new Date(endIso));
  const startHour = +start.hour;
  const endHour = +end.hour;
  const samePeriod = startHour < 12 === endHour < 12;
  const face = (hour: number) => (hour % 12 === 0 ? 12 : hour % 12);
  const startText = samePeriod ? `${face(startHour)}:${start.minute}` : `${face(startHour)}:${start.minute} ${startHour < 12 ? 'AM' : 'PM'}`;
  return `${startText}–${face(endHour)}:${end.minute} ${endHour < 12 ? 'AM' : 'PM'}`;
}

export function campusHour(iso: string) {
  const part = campusParts(new Date(iso));
  return +part.hour + +part.minute / 60;
}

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

export type CampusDate = { year: number; month: number; day: number };

/** Today and the following days as Philadelphia calendar dates. */
export function upcomingCampusDates(count: number, now = new Date()): CampusDate[] {
  return Array.from({ length: count }, (_, index) => {
    const part = campusParts(new Date(now.getTime() + index * 24 * 3600 * 1000));
    return { year: +part.year, month: +part.month, day: +part.day };
  });
}

/** "Today", "Tomorrow", or "Thu 3". */
export function campusDateLabel(date: CampusDate, index: number) {
  if (index === 0) return 'Today';
  if (index === 1) return 'Tomorrow';
  const weekday = new Date(Date.UTC(date.year, date.month - 1, date.day, 12)).getUTCDay();
  return `${DAYS[weekday]} ${date.day}`;
}

/**
 * Read a typed time such as "2:30 PM", "2pm", "14:30" or "1430".
 * Returns minutes after midnight, or null if it is not a time.
 */
export function parseClock(text: string): number | null {
  const match = text.trim().toLowerCase().replace(/\s+/g, '').match(/^(\d{1,2})(?::?(\d{2}))?(am|pm|a|p)?$/);
  if (!match) return null;
  let hour = +match[1];
  const minute = match[2] ? +match[2] : 0;
  const period = match[3]?.[0];
  if (minute > 59) return null;
  if (period) {
    if (hour < 1 || hour > 12) return null;
    hour = (hour % 12) + (period === 'p' ? 12 : 0);
  } else if (hour > 23) {
    return null;
  }
  return hour * 60 + minute;
}

/** ISO timestamp for a Philadelphia wall-clock time, with the right EST/EDT offset. */
export function campusWallClockStamp(date: CampusDate, minutesAfterMidnight: number) {
  const wallAsUtc = Date.UTC(date.year, date.month - 1, date.day, 0, minutesAfterMidnight);
  // Philadelphia is 4 or 5 hours behind UTC; measure the offset at that moment and correct once.
  const offsetAt = (instant: number) => {
    const part = campusParts(new Date(instant));
    return Date.UTC(+part.year, +part.month - 1, +part.day, +part.hour, +part.minute) - instant;
  };
  const guess = wallAsUtc - offsetAt(wallAsUtc);
  return campusStamp(new Date(wallAsUtc - offsetAt(guess)));
}
