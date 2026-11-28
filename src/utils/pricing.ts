/**
 * GioCasa Official Pricing Calculation
 * - Pool: Exactly ₹4 per minute (15m = ₹60, 30m = ₹120, 45m = ₹180, 60m = ₹240)
 * - PlayStation: ₹150 single (1P), ₹250 double (2P) per hour (+₹100/hr per additional player)
 * - Racing: ₹200/hr base (1P), +₹100 per additional player (+100/hr each)
 */
export function calculateBookingPrice(
  category: string,
  durationMinutes: number,
  numberOfPeople: number = 1,
  fallbackRatePerHour: number = 150
): number {
  if (category === 'pool') {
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

export function getPricingDescription(category: string): string {
  switch (category) {
    case 'pool':
      return '₹4 / min (₹120 / 30m • ₹240 / hr)';
    case 'ps5':
      return '₹150 / hr (Single) • ₹250 / hr (Double)';
    case 'racing':
      return '₹200 / hr (+₹100 per extra player)';
    default:
      return 'Standard Rates';
  }
}
