/**
 * Timezone and Date calculations for GioCasa (Asia/Kolkata - IST UTC+5:30)
 */

export const TIMEZONE = 'Asia/Kolkata';

export type DayOfWeekAbbrev = 'sun' | 'mon' | 'tue' | 'wed' | 'thu' | 'fri' | 'sat';

export function getNowInKolkata(): {
  dateStr: string; // YYYY-MM-DD
  timeStr: string; // HH:mm
  dayOfWeek: number; // 0 = Sunday, 1 = Monday, ..., 6 = Saturday
  totalMinutes: number;
} {
  const now = new Date();
  
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  });

  const parts = formatter.formatToParts(now);
  const partMap: Record<string, string> = {};
  for (const part of parts) {
    partMap[part.type] = part.value;
  }

  const dateStr = `${partMap.year}-${partMap.month}-${partMap.day}`;
  const rawHour = parseInt(partMap.hour || '0', 10);
  const hour = rawHour % 24;
  const minute = parseInt(partMap.minute || '0', 10);
  const timeStr = `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
  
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

export function timeToMinutes(timeStr: string): number {
  const [h, m] = timeStr.split(':').map(Number);
  return h * 60 + (m || 0);
}

export function minutesToTime(totalMinutes: number): string {
  const h = Math.floor(totalMinutes / 60);
  const m = totalMinutes % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

export function formatTo12Hour(timeStr: string): string {
  const mins = timeToMinutes(timeStr);
  const hours = Math.floor(mins / 60);
  const minutes = mins % 60;
  const period = hours >= 12 ? 'PM' : 'AM';
  const displayHours = hours % 12 === 0 ? 12 : hours % 12;
  return `${displayHours}:${String(minutes).padStart(2, '0')} ${period}`;
}

export function getDayOfWeekFromDate(dateStr: string): DayOfWeekAbbrev {
  const [year, month, day] = dateStr.split('-').map(Number);
  const d = new Date(Date.UTC(year, month - 1, day, 12, 0, 0));
  const dayIndex = d.getUTCDay();
  const map: DayOfWeekAbbrev[] = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
  return map[dayIndex];
}

export function addDaysToDate(dateStr: string, days: number): string {
  const [year, month, day] = dateStr.split('-').map(Number);
  const d = new Date(Date.UTC(year, month - 1, day + days, 12, 0, 0));
  return d.toISOString().split('T')[0];
}

export function isDateInRange(dateStr: string, startDate: string, endDate?: string): boolean {
  if (dateStr < startDate) return false;
  if (endDate && dateStr > endDate) return false;
  return true;
}
