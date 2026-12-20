/**
 * Timezone and Date calculations for GioCasa (Asia/Kolkata - IST UTC+5:30)
 */

export const TIMEZONE = 'Asia/Kolkata';

export function getNowInKolkata(): {
  dateStr: string; // YYYY-MM-DD
  timeStr: string; // HH:mm
  dayOfWeek: number; // 0 = Sunday, 1 = Monday, ..., 6 = Saturday
  totalMinutes: number;
} {
  const now = new Date();
  
  // Format to Asia/Kolkata locale string.
  // IMPORTANT: Use hourCycle:'h23' (NOT hour12:false) to guarantee midnight
  // formats as '00' and not '24'. When hour12:false is used with the 'en-CA'
  // locale on Node.js (V8), the h24 cycle is chosen, which returns '24' for
  // 00:xx — causing totalMinutes = 1486 and all slots appearing as "passed".
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23', // h23 = 0–23, never returns 24
  });

  const parts = formatter.formatToParts(now);
  const partMap: Record<string, string> = {};
  for (const part of parts) {
    partMap[part.type] = part.value;
  }

  const dateStr = `${partMap.year}-${partMap.month}-${partMap.day}`;
  // Defensive: normalize hour 24 → 0 in case the runtime still returns h24
  const rawHour = parseInt(partMap.hour || '0', 10);
  const hour = rawHour % 24;
  const minute = parseInt(partMap.minute || '0', 10);
  const timeStr = `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
  
  // Determine day of week in Asia/Kolkata
  const dayFormatter = new Intl.DateTimeFormat('en-US', {
    timeZone: TIMEZONE,
    weekday: 'short',
  });
  const weekday = dayFormatter.format(now);
  const weekdayMap: Record<string, number> = {
    Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6
  };
  const dayOfWeek = weekdayMap[weekday] ?? now.getDay();

  return {
    dateStr,
    timeStr,
    dayOfWeek,
    totalMinutes: hour * 60 + minute,
  };
}

/**
 * Converts 'HH:mm' string to total minutes from midnight (e.g. '14:30' -> 870)
 */
export function timeToMinutes(timeStr: string): number {
  const [h, m] = timeStr.split(':').map(Number);
  return h * 60 + (m || 0);
}

/**
 * Converts total minutes from midnight to 'HH:mm' string
 */
export function minutesToTime(totalMinutes: number): string {
  const h = Math.floor(totalMinutes / 60);
  const m = totalMinutes % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

/**
 * Formats 24h '14:30' into 12h readable '2:30 PM'
 */
export function formatTo12Hour(timeStr: string): string {
  const mins = timeToMinutes(timeStr);
  const hours = Math.floor(mins / 60);
  const minutes = mins % 60;
  const period = hours >= 12 ? 'PM' : 'AM';
  const displayHours = hours % 12 === 0 ? 12 : hours % 12;
  return `${displayHours}:${String(minutes).padStart(2, '0')} ${period}`;
}

/**
 * GioCasa Operating Hours:
 * Daily: 11:00 AM – 11:00 PM (11:00 to 23:00)
 */
export function getOperatingHours(_dateStr: string): {
  openMinutes: number;
  closeMinutes: number;
  openTime: string;
  closeTime: string;
  isOpenDay: boolean;
} {
  const openMinutes = 11 * 60; // 11:00 AM (660)
  const closeMinutes = 23 * 60; // 11:00 PM (1380)

  return {
    openMinutes,
    closeMinutes,
    openTime: '11:00',
    closeTime: '23:00',
    isOpenDay: true,
  };
}

/**
 * Checks whether two time intervals overlap (with robust midnight-crossing support).
 * Accepts minutes as numbers or 'HH:mm' strings.
 */
export function doIntervalsOverlap(
  startA: number | string,
  endA: number | string,
  startB: number | string,
  endB: number | string
): boolean {
  const sANum = typeof startA === 'string' ? timeToMinutes(startA) : startA;
  const eANum = typeof endA === 'string' ? timeToMinutes(endA) : endA;
  const sBNum = typeof startB === 'string' ? timeToMinutes(startB) : startB;
  const eBNum = typeof endB === 'string' ? timeToMinutes(endB) : endB;

  const slicesA = eANum <= sANum ? [[sANum, 1440], [0, eANum]] : [[sANum, eANum]];
  const slicesB = eBNum <= sBNum ? [[sBNum, 1440], [0, eBNum]] : [[sBNum, eBNum]];

  for (const [sA, eA] of slicesA) {
    for (const [sB, eB] of slicesB) {
      if (sA < eB && eA > sB) return true;
    }
  }
  return false;
}

/**
 * Generates an alphanumeric uppercase booking ID like 'GC-A9F43B'
 */
export function generateBookingId(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 6; i++) {
    code += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return `GC-${code}`;
}

export type DayOfWeekAbbrev = 'sun' | 'mon' | 'tue' | 'wed' | 'thu' | 'fri' | 'sat';

/**
 * Returns day of week ('sun'..'sat') for a 'YYYY-MM-DD' date string
 */
export function getDayOfWeekFromDate(dateStr: string): DayOfWeekAbbrev {
  const [year, month, day] = dateStr.split('-').map(Number);
  const d = new Date(Date.UTC(year, month - 1, day, 12, 0, 0));
  const dayIndex = d.getUTCDay();
  const map: DayOfWeekAbbrev[] = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
  return map[dayIndex];
}

/**
 * Adds N days to a 'YYYY-MM-DD' string and returns the new 'YYYY-MM-DD' string
 */
export function addDaysToDate(dateStr: string, days: number): string {
  const [year, month, day] = dateStr.split('-').map(Number);
  const d = new Date(Date.UTC(year, month - 1, day + days, 12, 0, 0));
  return d.toISOString().split('T')[0];
}

/**
 * Checks if target 'YYYY-MM-DD' is on or after startDate and on or before endDate (if set)
 */
export function isDateInRange(dateStr: string, startDate: string, endDate?: string): boolean {
  if (dateStr < startDate) return false;
  if (endDate && dateStr > endDate) return false;
  return true;
}

/**
 * Difference in days from startDateStr to endDateStr ('YYYY-MM-DD')
 */
export function diffDaysBetweenDates(startDateStr: string, endDateStr: string): number {
  const [y1, m1, d1] = startDateStr.split('-').map(Number);
  const [y2, m2, d2] = endDateStr.split('-').map(Number);
  const t1 = Date.UTC(y1, (m1 || 1) - 1, d1 || 1, 12, 0, 0);
  const t2 = Date.UTC(y2, (m2 || 1) - 1, d2 || 1, 12, 0, 0);
  return Math.round((t2 - t1) / (24 * 60 * 60 * 1000));
}

const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

const WEEKDAY_FULL: Record<string, string> = {
  mon: 'Monday',
  tue: 'Tuesday',
  wed: 'Wednesday',
  thu: 'Thursday',
  fri: 'Friday',
  sat: 'Saturday',
  sun: 'Sunday',
};

/**
 * Formats '2026-12-01' -> '1 December' (or '1 December 2026' when includeYear=true)
 */
export function formatReadableDate(dateStr?: string, includeYear = false): string {
  if (!dateStr || !/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return dateStr || '';
  const [year, month, day] = dateStr.split('-').map(Number);
  const monthName = MONTH_NAMES[(month || 1) - 1] || String(month);
  return includeYear ? `${day} ${monthName} ${year}` : `${day} ${monthName}`;
}

/**
 * Formats period like '1 December – 31 December' or 'From 1 December (Ongoing)'
 */
export function formatDateRangePeriod(startDate: string, endDate?: string): string {
  if (!startDate) return '';
  if (!endDate) {
    return `From ${formatReadableDate(startDate, true)} (Ongoing)`;
  }
  const startYear = startDate.slice(0, 4);
  const endYear = endDate.slice(0, 4);
  const sameYear = startYear === endYear;
  return `${formatReadableDate(startDate, !sameYear)} – ${formatReadableDate(endDate, !sameYear)}`;
}

/**
 * Formats frequency + selectedDays into natural English summary like 'Every Monday, Wednesday and Friday'
 */
export function formatRecurringScheduleDays(
  frequency: string,
  selectedDays?: string[]
): string {
  const days = Array.isArray(selectedDays) ? selectedDays : [];
  if (frequency === 'daily' || days.length === 7 || days.length === 0) {
    return 'Every day';
  }
  const order = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];
  const sorted = order
    .filter((d) => days.includes(d))
    .map((d) => WEEKDAY_FULL[d] || d);
  if (sorted.length === 1) return `Every ${sorted[0]}`;
  if (sorted.length === 2) return `Every ${sorted[0]} and ${sorted[1]}`;
  return `Every ${sorted.slice(0, -1).join(', ')} and ${sorted[sorted.length - 1]}`;
}
