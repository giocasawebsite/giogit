/**
 * Utility for categorizing and color-coding bookings by date
 * (Today, Tomorrow, Later, and Past) in Asia/Kolkata timezone.
 */

export type BookingDateCategory = 'today' | 'tomorrow' | 'later' | 'past';

export interface BookingDateStyle {
  category: BookingDateCategory;
  label: string;
  badgeClass: string;
  rowBorderClass: string;
  rowBgClass: string;
  cardBorderClass: string;
  cardBgClass: string;
  dotColorClass: string;
  textColorClass: string;
  headerBadgeClass: string;
}

export function getKolkataDates(): { todayStr: string; tomorrowStr: string } {
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  const now = new Date();
  const todayStr = formatter.format(now); // e.g. "2026-11-27"

  // Derive tomorrow reliably using UTC date arithmetic
  const [year, month, day] = todayStr.split('-').map(Number);
  const nextDay = new Date(Date.UTC(year, month - 1, day + 1));
  const tomorrowStr = nextDay.toISOString().slice(0, 10);

  return { todayStr, tomorrowStr };
}

export function getBookingDateCategory(bookingDate: string | undefined | null): BookingDateCategory {
  if (!bookingDate) return 'past';
  const cleanDate = bookingDate.trim().slice(0, 10);
  const { todayStr, tomorrowStr } = getKolkataDates();

  if (cleanDate === todayStr) {
    return 'today';
  } else if (cleanDate === tomorrowStr) {
    return 'tomorrow';
  } else if (cleanDate > tomorrowStr) {
    return 'later';
  } else {
    return 'past';
  }
}

export function getBookingDateStyle(bookingDate: string | undefined | null): BookingDateStyle {
  const category = getBookingDateCategory(bookingDate);

  switch (category) {
    case 'today':
      return {
        category,
        label: 'Today',
        badgeClass: 'bg-amber-500/20 text-amber-300 border border-amber-500/40 ring-1 ring-amber-500/20',
        rowBorderClass: 'border-l-4 border-l-amber-500',
        rowBgClass: 'bg-amber-500/[0.04] hover:bg-amber-500/[0.09]',
        cardBorderClass: 'border-amber-500/50 hover:border-amber-400 ring-1 ring-amber-500/20',
        cardBgClass: 'bg-gradient-to-br from-amber-950/25 via-brand-surfaceElevated to-brand-surface',
        dotColorClass: 'bg-amber-400 ring-amber-400/40',
        textColorClass: 'text-amber-400',
        headerBadgeClass: 'bg-amber-500 text-brand-dark font-black',
      };

    case 'tomorrow':
      return {
        category,
        label: 'Tomorrow',
        badgeClass: 'bg-cyan-500/20 text-cyan-300 border border-cyan-500/40 ring-1 ring-cyan-500/20',
        rowBorderClass: 'border-l-4 border-l-cyan-400',
        rowBgClass: 'bg-cyan-500/[0.04] hover:bg-cyan-500/[0.09]',
        cardBorderClass: 'border-cyan-500/50 hover:border-cyan-400 ring-1 ring-cyan-500/20',
        cardBgClass: 'bg-gradient-to-br from-cyan-950/25 via-brand-surfaceElevated to-brand-surface',
        dotColorClass: 'bg-cyan-400 ring-cyan-400/40',
        textColorClass: 'text-cyan-400',
        headerBadgeClass: 'bg-cyan-400 text-cyan-950 font-black',
      };

    case 'later':
      return {
        category,
        label: 'Later',
        badgeClass: 'bg-purple-500/20 text-purple-300 border border-purple-500/40 ring-1 ring-purple-500/20',
        rowBorderClass: 'border-l-4 border-l-purple-500',
        rowBgClass: 'bg-purple-500/[0.03] hover:bg-purple-500/[0.08]',
        cardBorderClass: 'border-purple-500/50 hover:border-purple-400 ring-1 ring-purple-500/20',
        cardBgClass: 'bg-gradient-to-br from-purple-950/20 via-brand-surfaceElevated to-brand-surface',
        dotColorClass: 'bg-purple-400 ring-purple-400/40',
        textColorClass: 'text-purple-400',
        headerBadgeClass: 'bg-purple-400 text-purple-950 font-black',
      };

    case 'past':
    default:
      return {
        category: 'past',
        label: 'Past',
        badgeClass: 'bg-stone-800/80 text-stone-400 border border-stone-700/60',
        rowBorderClass: 'border-l-2 border-l-stone-700/80',
        rowBgClass: 'hover:bg-brand-surfaceElevated/40 opacity-85',
        cardBorderClass: 'border-brand-border/60 hover:border-brand-border',
        cardBgClass: 'bg-brand-surface/40',
        dotColorClass: 'bg-stone-500 ring-stone-500/30',
        textColorClass: 'text-stone-400',
        headerBadgeClass: 'bg-stone-700 text-stone-200 font-bold',
      };
  }
}
