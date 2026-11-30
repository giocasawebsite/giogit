/**
 * GioCasa Official Pricing Calculation (Backend)
 * - Pool: Exactly ₹4 per minute (15m = ₹60, 30m = ₹120, 45m = ₹180, 60m = ₹240)
 * - PlayStation: ₹150 single (1P), ₹250 double (2P) per hour (+₹100/hr per additional player)
 * - Racing: ₹200/hr base (1P), +₹100 per additional player (+100/hr each)
 * 
 * Happy Hours Offer (8-Ball Slate Pool only):
 * - Days: Monday to Friday
 * - Timing: 11:00 AM – 3:00 PM (Asia/Kolkata)
 * - 30 mins: Regular ₹120 -> Happy Hours ₹99 (Save ₹21)
 * - 60 mins: Regular ₹240 -> Happy Hours ₹179 (Save ₹61)
 * - 90 mins: Regular ₹360 -> Happy Hours ₹249 (Save ₹111)
 * - 120 mins: Regular ₹480 -> Happy Hours ₹329 (Save ₹151)
 */

export interface HappyHoursPricingTier {
  durationMinutes: number;
  regularPrice: number;
  happyHoursPrice: number;
}

export interface HappyHoursSettings {
  enabled: boolean;
  applicableCategory: string; // 'pool'
  eligibleDays: number[]; // 1=Mon, 2=Tue, 3=Wed, 4=Thu, 5=Fri
  startTime: string; // '11:00'
  endTime: string;   // '15:00'
  timezone: string;  // 'Asia/Kolkata'
  pricingTiers: HappyHoursPricingTier[];
  updatedAt?: string;
  updatedBy?: string;
}

export const DEFAULT_HAPPY_HOURS_SETTINGS: HappyHoursSettings = {
  enabled: true,
  applicableCategory: 'pool',
  eligibleDays: [1, 2, 3, 4, 5], // Monday through Friday
  startTime: '11:00',
  endTime: '15:00',
  timezone: 'Asia/Kolkata',
  pricingTiers: [
    { durationMinutes: 30, regularPrice: 120, happyHoursPrice: 99 },
    { durationMinutes: 60, regularPrice: 240, happyHoursPrice: 179 },
    { durationMinutes: 90, regularPrice: 360, happyHoursPrice: 249 },
    { durationMinutes: 120, regularPrice: 480, happyHoursPrice: 329 },
  ],
};

export interface HappyHoursEvaluation {
  isEligible: boolean;
  isHappyHourBooking: boolean;
  discountApplied: boolean;
  regularPrice: number;
  finalPrice: number;
  discountAmount: number;
  tierMatched?: HappyHoursPricingTier;
  reason?: string;
  minutesInsideHappyHours: number;
  minutesOutsideHappyHours: number;
  pricingType: 'promotional_exact' | 'boundary_pro_rated' | 'standard';
}

function timeStringToMinutes(t: string): number {
  if (!t) return 0;
  const parts = t.split(':').map((p) => parseInt(p, 10));
  const h = parts[0] || 0;
  const m = parts[1] || 0;
  return h * 60 + m;
}

/**
 * Calculates day of week in Asia/Kolkata for a YYYY-MM-DD date.
 * Returns 0=Sunday, 1=Monday, ..., 6=Saturday.
 */
export function getKolkataDayOfWeek(dateStr: string): number {
  try {
    const [y, m, d] = dateStr.split('-').map(Number);
    // Create UTC midnight then shift or inspect via Intl
    const dt = new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
    const weekdayStr = dt.toLocaleDateString('en-US', { timeZone: 'Asia/Kolkata', weekday: 'short' });
    const dayMap: Record<string, number> = {
      Sun: 0,
      Mon: 1,
      Tue: 2,
      Wed: 3,
      Thu: 4,
      Fri: 5,
      Sat: 6,
    };
    return dayMap[weekdayStr] ?? dt.getUTCDay();
  } catch {
    return 0;
  }
}

/**
 * Calculate the cost of pool minutes played during Happy Hours.
 */
function calculateHappyHourPoolMinutesCost(minutes: number, tiers: HappyHoursPricingTier[]): number {
  if (minutes <= 0) return 0;
  // Look for exact tier
  const exact = tiers.find((t) => t.durationMinutes === minutes);
  if (exact) return exact.happyHoursPrice;

  if (minutes < 30) {
    // Under 30m: standard pool rate
    return minutes * 4;
  }

  // Pick largest tier that fits, then price remaining
  const sortedTiers = [...tiers].sort((a, b) => b.durationMinutes - a.durationMinutes);
  for (const tier of sortedTiers) {
    if (minutes >= tier.durationMinutes) {
      const remainingMins = minutes - tier.durationMinutes;
      return tier.happyHoursPrice + calculateHappyHourPoolMinutesCost(remainingMins, tiers);
    }
  }

  return minutes * 4;
}

/**
 * Evaluates Happy Hours qualification and pricing for pool bookings.
 */
export function evaluateHappyHours(
  category: string,
  durationMinutes: number,
  date?: string,
  startTime?: string,
  endTime?: string,
  customSettings?: HappyHoursSettings
): HappyHoursEvaluation {
  const settings = customSettings || DEFAULT_HAPPY_HOURS_SETTINGS;
  const regularPoolPrice = Math.round(durationMinutes * 4);

  // 1. Category check: Pool only
  if (category !== 'pool') {
    return {
      isEligible: false,
      isHappyHourBooking: false,
      discountApplied: false,
      regularPrice: regularPoolPrice,
      finalPrice: regularPoolPrice,
      discountAmount: 0,
      minutesInsideHappyHours: 0,
      minutesOutsideHappyHours: durationMinutes,
      pricingType: 'standard',
      reason: 'Happy Hours promotion is exclusive to 8-Ball Slate Pool Tables.',
    };
  }

  // 2. Settings enabled check
  if (!settings.enabled) {
    return {
      isEligible: false,
      isHappyHourBooking: false,
      discountApplied: false,
      regularPrice: regularPoolPrice,
      finalPrice: regularPoolPrice,
      discountAmount: 0,
      minutesInsideHappyHours: 0,
      minutesOutsideHappyHours: durationMinutes,
      pricingType: 'standard',
      reason: 'Happy Hours is currently inactive.',
    };
  }

  // 3. Date check (Monday to Friday)
  if (!date) {
    return {
      isEligible: false,
      isHappyHourBooking: false,
      discountApplied: false,
      regularPrice: regularPoolPrice,
      finalPrice: regularPoolPrice,
      discountAmount: 0,
      minutesInsideHappyHours: 0,
      minutesOutsideHappyHours: durationMinutes,
      pricingType: 'standard',
      reason: 'Date is required to check Happy Hours eligibility.',
    };
  }

  const dayOfWeek = getKolkataDayOfWeek(date);
  const isEligibleDay = settings.eligibleDays.includes(dayOfWeek);
  if (!isEligibleDay) {
    return {
      isEligible: false,
      isHappyHourBooking: false,
      discountApplied: false,
      regularPrice: regularPoolPrice,
      finalPrice: regularPoolPrice,
      discountAmount: 0,
      minutesInsideHappyHours: 0,
      minutesOutsideHappyHours: durationMinutes,
      pricingType: 'standard',
      reason: 'Happy Hours offer is valid Monday through Friday only.',
    };
  }

  // 4. Time window check (11:00 to 15:00)
  if (!startTime) {
    return {
      isEligible: false,
      isHappyHourBooking: false,
      discountApplied: false,
      regularPrice: regularPoolPrice,
      finalPrice: regularPoolPrice,
      discountAmount: 0,
      minutesInsideHappyHours: 0,
      minutesOutsideHappyHours: durationMinutes,
      pricingType: 'standard',
      reason: 'Start time is required to check Happy Hours eligibility.',
    };
  }

  const startMins = timeStringToMinutes(startTime);
  const endMins = endTime ? timeStringToMinutes(endTime) : startMins + durationMinutes;
  const actualDuration = endMins > startMins ? endMins - startMins : durationMinutes;

  const hhStartMins = timeStringToMinutes(settings.startTime || '11:00');
  const hhEndMins = timeStringToMinutes(settings.endTime || '15:00');

  // Compute overlap with Happy Hours window
  const overlapStart = Math.max(startMins, hhStartMins);
  const overlapEnd = Math.min(endMins, hhEndMins);
  const minutesInside = Math.max(0, overlapEnd - overlapStart);
  const minutesOutside = actualDuration - minutesInside;

  // Case A: Completely outside Happy Hours
  if (minutesInside <= 0) {
    return {
      isEligible: false,
      isHappyHourBooking: false,
      discountApplied: false,
      regularPrice: regularPoolPrice,
      finalPrice: regularPoolPrice,
      discountAmount: 0,
      minutesInsideHappyHours: 0,
      minutesOutsideHappyHours: actualDuration,
      pricingType: 'standard',
      reason: `Booking is outside Happy Hours (${settings.startTime} – ${settings.endTime}).`,
    };
  }

  // Case B: Entirely within Happy Hours (100% inside window)
  if (startMins >= hhStartMins && endMins <= hhEndMins) {
    const tier = settings.pricingTiers.find((t) => t.durationMinutes === actualDuration);
    if (tier) {
      const finalPrice = tier.happyHoursPrice;
      const discountAmount = Math.max(0, tier.regularPrice - finalPrice);
      return {
        isEligible: true,
        isHappyHourBooking: true,
        discountApplied: discountAmount > 0,
        regularPrice: tier.regularPrice,
        finalPrice,
        discountAmount,
        tierMatched: tier,
        minutesInsideHappyHours: actualDuration,
        minutesOutsideHappyHours: 0,
        pricingType: 'promotional_exact',
        reason: `Happy Hours offer applied (${actualDuration}m at ₹${finalPrice}).`,
      };
    }

    // Inside window but non-standard duration (e.g. 15m or 45m)
    const finalPrice = calculateHappyHourPoolMinutesCost(actualDuration, settings.pricingTiers);
    const discountAmount = Math.max(0, regularPoolPrice - finalPrice);
    return {
      isEligible: true,
      isHappyHourBooking: true,
      discountApplied: discountAmount > 0,
      regularPrice: regularPoolPrice,
      finalPrice,
      discountAmount,
      minutesInsideHappyHours: actualDuration,
      minutesOutsideHappyHours: 0,
      pricingType: 'promotional_exact',
      reason: `Happy Hours pricing applied for ${actualDuration}m session.`,
    };
  }

  // Case C: Booking crosses the Happy Hours boundary
  // As required: "If a booking crosses the Happy Hours boundary, do not incorrectly apply the full promotional price. Validate it using the backend pricing rules."
  const insideCost = calculateHappyHourPoolMinutesCost(minutesInside, settings.pricingTiers);
  const outsideCost = Math.round(minutesOutside * 4); // Standard ₹4/min for minutes outside
  const boundaryFinalPrice = insideCost + outsideCost;
  const boundaryDiscountAmount = Math.max(0, regularPoolPrice - boundaryFinalPrice);

  return {
    isEligible: true,
    isHappyHourBooking: true,
    discountApplied: boundaryDiscountAmount > 0,
    regularPrice: regularPoolPrice,
    finalPrice: boundaryFinalPrice,
    discountAmount: boundaryDiscountAmount,
    minutesInsideHappyHours: minutesInside,
    minutesOutsideHappyHours: minutesOutside,
    pricingType: 'boundary_pro_rated',
    reason: `Boundary booking: ${minutesInside}m in Happy Hours + ${minutesOutside}m standard (₹4/min).`,
  };
}

export function calculateBookingPrice(
  category: string,
  durationMinutes: number,
  numberOfPeople: number = 1,
  fallbackRatePerHour: number = 150,
  context?: {
    date?: string;
    startTime?: string;
    endTime?: string;
    happyHoursSettings?: HappyHoursSettings;
  }
): number {
  if (category === 'pool') {
    if (context?.date && context?.startTime) {
      const evaluation = evaluateHappyHours(
        category,
        durationMinutes,
        context.date,
        context.startTime,
        context.endTime,
        context.happyHoursSettings
      );
      return evaluation.finalPrice;
    }
    return Math.round(durationMinutes * 4);
  }

  if (category === 'racing') {
    const hourlyRate = 200 + Math.max(0, numberOfPeople - 1) * 100;
    return Math.round((hourlyRate * durationMinutes) / 60);
  }

  if (category === 'ps5') {
    const hourlyRate = numberOfPeople <= 1 ? 150 : 150 + (numberOfPeople - 1) * 100;
    return Math.round((hourlyRate * durationMinutes) / 60);
  }

  return Math.round((fallbackRatePerHour * durationMinutes) / 60);
}
