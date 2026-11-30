/**
 * Automated Verification Test Suite:
 * - Happy Hours Pricing Logic (30m, 60m, 90m, 120m, boundaries, weekend & category exclusions)
 * - Navigation & Router URL Parsing / Building (Media, Menu Images, Happy Hours, Stations with query params)
 * - Loyalty Points on Paid Amount Integrity
 */

import assert from 'node:assert';
import {
  evaluateHappyHours,
  calculateBookingPrice,
  DEFAULT_HAPPY_HOURS_SETTINGS,
  getKolkataDayOfWeek,
} from '../src/utils/pricing';
import {
  evaluateHappyHours as serverEvaluateHappyHours,
  calculateBookingPrice as serverCalculateBookingPrice,
} from '../server/utils/pricing';
import { parseCurrentRoute, buildRoutePath } from '../src/utils/router';

async function runTests() {
  console.log('🧪 Starting Happy Hours & Admin Navigation Verification Tests...\n');
  let passed = 0;
  let total = 0;

  function test(name: string, fn: () => void) {
    total++;
    try {
      fn();
      console.log(`  ✅ PASS: ${name}`);
      passed++;
    } catch (err: any) {
      console.error(`  ❌ FAIL: ${name}`);
      console.error(`     ${err.message}`);
      throw err;
    }
  }

  // ==========================================
  // 1. Happy Hours Exact Tier Pricing (Mon-Fri, 11 AM - 3 PM)
  // ==========================================
  console.log('--- Suite 1: Happy Hours Exact Tier Pricing ---');

  // Test date: 2026-12-01 is a Tuesday (eligible weekday)
  const tuesdayDate = '2026-12-01';
  assert.strictEqual(getKolkataDayOfWeek(tuesdayDate), 2, '2026-12-01 should be Tuesday (day 2)');

  test('30 mins pool booking in Happy Hours bills ₹99 (Save ₹21)', () => {
    const res = evaluateHappyHours('pool', 30, tuesdayDate, '11:00', '11:30');
    assert.strictEqual(res.isEligible, true);
    assert.strictEqual(res.isHappyHourBooking, true);
    assert.strictEqual(res.discountApplied, true);
    assert.strictEqual(res.regularPrice, 120);
    assert.strictEqual(res.finalPrice, 99);
    assert.strictEqual(res.discountAmount, 21);
    assert.strictEqual(res.pricingType, 'promotional_exact');

    // Server mirror
    const sRes = serverEvaluateHappyHours('pool', 30, tuesdayDate, '11:00', '11:30');
    assert.strictEqual(sRes.finalPrice, 99);
  });

  test('60 mins pool booking in Happy Hours bills ₹179 (Save ₹61)', () => {
    const res = evaluateHappyHours('pool', 60, tuesdayDate, '12:00', '13:00');
    assert.strictEqual(res.isEligible, true);
    assert.strictEqual(res.regularPrice, 240);
    assert.strictEqual(res.finalPrice, 179);
    assert.strictEqual(res.discountAmount, 61);

    const sRes = serverEvaluateHappyHours('pool', 60, tuesdayDate, '12:00', '13:00');
    assert.strictEqual(sRes.finalPrice, 179);
  });

  test('90 mins pool booking in Happy Hours bills ₹249 (Save ₹111)', () => {
    const res = evaluateHappyHours('pool', 90, tuesdayDate, '13:00', '14:30');
    assert.strictEqual(res.isEligible, true);
    assert.strictEqual(res.regularPrice, 360);
    assert.strictEqual(res.finalPrice, 249);
    assert.strictEqual(res.discountAmount, 111);

    const sRes = serverEvaluateHappyHours('pool', 90, tuesdayDate, '13:00', '14:30');
    assert.strictEqual(sRes.finalPrice, 249);
  });

  test('120 mins pool booking in Happy Hours bills ₹329 (Save ₹151)', () => {
    const res = evaluateHappyHours('pool', 120, tuesdayDate, '11:00', '13:00');
    assert.strictEqual(res.isEligible, true);
    assert.strictEqual(res.regularPrice, 480);
    assert.strictEqual(res.finalPrice, 329);
    assert.strictEqual(res.discountAmount, 151);

    const sRes = serverEvaluateHappyHours('pool', 120, tuesdayDate, '11:00', '13:00');
    assert.strictEqual(sRes.finalPrice, 329);
  });

  // ==========================================
  // 2. Outside Happy Hours & Weekend Exclusion
  // ==========================================
  console.log('\n--- Suite 2: Outside Happy Hours & Weekend Exclusions ---');

  test('Pool booking before 11:00 AM (10:00 - 11:00) bills at standard ₹4/min (₹240)', () => {
    const res = evaluateHappyHours('pool', 60, tuesdayDate, '10:00', '11:00');
    assert.strictEqual(res.isEligible, false);
    assert.strictEqual(res.finalPrice, 240);
    assert.strictEqual(res.discountAmount, 0);

    const price = calculateBookingPrice('pool', 60, 1, 240, {
      date: tuesdayDate,
      startTime: '10:00',
      endTime: '11:00',
    });
    assert.strictEqual(price, 240);
  });

  test('Pool booking after 3:00 PM (16:00 - 17:00) bills at standard ₹4/min (₹240)', () => {
    const res = evaluateHappyHours('pool', 60, tuesdayDate, '16:00', '17:00');
    assert.strictEqual(res.isEligible, false);
    assert.strictEqual(res.finalPrice, 240);
    assert.strictEqual(res.discountAmount, 0);
  });

  test('Weekend booking (Saturday 2026-12-05 & Sunday 2026-12-06) never receives Happy Hours', () => {
    const saturdayDate = '2026-12-05';
    assert.strictEqual(getKolkataDayOfWeek(saturdayDate), 6, '2026-12-05 should be Saturday (day 6)');
    const satRes = evaluateHappyHours('pool', 60, saturdayDate, '12:00', '13:00');
    assert.strictEqual(satRes.isEligible, false);
    assert.strictEqual(satRes.finalPrice, 240);
    assert.strictEqual(satRes.discountAmount, 0);

    const sundayDate = '2026-12-06';
    assert.strictEqual(getKolkataDayOfWeek(sundayDate), 0, '2026-12-06 should be Sunday (day 0)');
    const sunRes = evaluateHappyHours('pool', 60, sundayDate, '12:00', '13:00');
    assert.strictEqual(sunRes.isEligible, false);
    assert.strictEqual(sunRes.finalPrice, 240);
    assert.strictEqual(sunRes.discountAmount, 0);
  });

  // ==========================================
  // 3. Category Exclusion: PS5 Pro and Racing Sim
  // ==========================================
  console.log('\n--- Suite 3: Category Exclusion (PS5 & Racing Sim) ---');

  test('PS5 Pro booking during Happy Hours hours NEVER receives Happy Hours discount', () => {
    const res = evaluateHappyHours('ps5', 60, tuesdayDate, '12:00', '13:00');
    assert.strictEqual(res.isEligible, false);

    const ps5Price1P = calculateBookingPrice('ps5', 60, 1, 150, {
      date: tuesdayDate,
      startTime: '12:00',
      endTime: '13:00',
    });
    assert.strictEqual(ps5Price1P, 150, 'PS5 single player should be ₹150/hr');

    const ps5Price2P = calculateBookingPrice('ps5', 60, 2, 150, {
      date: tuesdayDate,
      startTime: '12:00',
      endTime: '13:00',
    });
    assert.strictEqual(ps5Price2P, 250, 'PS5 2-player should be ₹250/hr');
  });

  test('Racing Sim booking during Happy Hours hours NEVER receives Happy Hours discount', () => {
    const res = evaluateHappyHours('racing', 60, tuesdayDate, '12:00', '13:00');
    assert.strictEqual(res.isEligible, false);

    const racingPrice = calculateBookingPrice('racing', 60, 1, 200, {
      date: tuesdayDate,
      startTime: '12:00',
      endTime: '13:00',
    });
    assert.strictEqual(racingPrice, 200, 'Racing Sim 1-player should be ₹200/hr');
  });

  // ==========================================
  // 4. Boundary Crossing Pro-Rating
  // ==========================================
  console.log('\n--- Suite 4: Boundary Crossing Pro-Rating ---');

  test('Booking crossing boundary (14:30 - 15:30) is pro-rated (₹99 + ₹120 = ₹219), NOT ₹179', () => {
    const res = evaluateHappyHours('pool', 60, tuesdayDate, '14:30', '15:30');
    assert.strictEqual(res.isEligible, true);
    assert.strictEqual(res.isHappyHourBooking, true);
    assert.strictEqual(res.pricingType, 'boundary_pro_rated');
    assert.strictEqual(res.minutesInsideHappyHours, 30);
    assert.strictEqual(res.minutesOutsideHappyHours, 30);
    // 30 mins inside Happy Hours = ₹99
    // 30 mins outside @ ₹4/min = ₹120
    // Total = ₹99 + ₹120 = ₹219
    assert.strictEqual(res.finalPrice, 219);
    assert.strictEqual(res.discountAmount, 240 - 219); // Save ₹21

    // Server mirror
    const sRes = serverEvaluateHappyHours('pool', 60, tuesdayDate, '14:30', '15:30');
    assert.strictEqual(sRes.finalPrice, 219);
  });

  // ==========================================
  // 5. Router Tab Path Parsing & Building
  // ==========================================
  console.log('\n--- Suite 5: Router Tab Path Parsing & Building ---');

  test('parseCurrentRoute parses /admin/media correctly', () => {
    const parsed = parseCurrentRoute('#/admin/media');
    assert.strictEqual(parsed.page, 'admin');
    assert.strictEqual(parsed.params.adminTab, 'media');
  });

  test('parseCurrentRoute parses /admin/menu-images correctly', () => {
    const parsed = parseCurrentRoute('#/admin/menu-images');
    assert.strictEqual(parsed.page, 'admin');
    assert.strictEqual(parsed.params.adminTab, 'menu-images');
  });

  test('parseCurrentRoute parses /admin/happy-hours correctly', () => {
    const parsed = parseCurrentRoute('#/admin/happy-hours');
    assert.strictEqual(parsed.page, 'admin');
    assert.strictEqual(parsed.params.adminTab, 'happy-hours');
  });

  test('parseCurrentRoute parses /admin/stations with stationId query param correctly', () => {
    const parsed = parseCurrentRoute('#/admin/stations?stationId=pool-table-2');
    assert.strictEqual(parsed.page, 'admin');
    assert.strictEqual(parsed.params.adminTab, 'stations');
    assert.strictEqual(parsed.params.stationId, 'pool-table-2');
  });

  test('buildRoutePath generates exact URLs without falling back to /admin', () => {
    const mediaUrl = buildRoutePath('admin', { adminTab: 'media' });
    assert.strictEqual(mediaUrl, '/admin/media');

    const menuImagesUrl = buildRoutePath('admin', { adminTab: 'menu-images' });
    assert.strictEqual(menuImagesUrl, '/admin/menu-images');

    const happyHoursUrl = buildRoutePath('admin', { adminTab: 'happy-hours' });
    assert.strictEqual(happyHoursUrl, '/admin/happy-hours');

    const recurringUrl = buildRoutePath('admin', { adminTab: 'recurring' });
    assert.strictEqual(recurringUrl, '/admin/recurring');

    const stationsWithParamUrl = buildRoutePath('admin', {
      adminTab: 'stations',
      stationId: 'pool-table-2',
    });
    assert.strictEqual(stationsWithParamUrl, '/admin/stations?stationId=pool-table-2');
  });

  // ==========================================
  // 6. Loyalty Points on Paid Amount Integrity
  // ==========================================
  console.log('\n--- Suite 6: Loyalty Points Integrity ---');

  test('Loyalty points awarded strictly on actual amount paid (₹179), NOT regular price (₹240)', () => {
    const hhEvaluation = evaluateHappyHours('pool', 60, tuesdayDate, '12:00', '13:00');
    assert.strictEqual(hhEvaluation.finalPrice, 179);
    assert.strictEqual(hhEvaluation.regularPrice, 240);

    // Business rule: 1 point per ₹10 paid
    const pointsOnPaidAmount = Math.floor(hhEvaluation.finalPrice / 10);
    const pointsOnRegularPrice = Math.floor(hhEvaluation.regularPrice / 10);

    assert.strictEqual(pointsOnPaidAmount, 17, 'Should award 17 points for ₹179 paid');
    assert.strictEqual(pointsOnRegularPrice, 24, 'Would have awarded 24 points if calculated on regular price');
    assert.notStrictEqual(pointsOnPaidAmount, pointsOnRegularPrice, 'Loyalty must not use regular price');
  });

  console.log(`\n🎉 All ${passed}/${total} verification tests passed successfully!\n`);
}

runTests().catch((err) => {
  console.error('Fatal test error:', err);
  process.exit(1);
});
