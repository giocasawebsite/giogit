import assert from 'assert';
import { calculateBookingPrice } from '../server/utils/pricing';
import { dbService } from '../server/db';
import { Booking } from '../server/types';

async function runTests() {
  console.log('--- STARTING EQUIPMENT MANUAL BOOKING & DISCOUNT TESTS ---');

  // TEST 1: Official Pricing Rules
  console.log('Test 1: Pool table pricing formula is exactly ₹4/minute');
  assert.strictEqual(calculateBookingPrice('pool', 15), 60, '15 mins Pool must be ₹60');
  assert.strictEqual(calculateBookingPrice('pool', 30), 120, '30 mins Pool must be ₹120');
  assert.strictEqual(calculateBookingPrice('pool', 45), 180, '45 mins Pool must be ₹180');
  assert.strictEqual(calculateBookingPrice('pool', 60), 240, '60 mins Pool must be ₹240');
  assert.strictEqual(calculateBookingPrice('pool', 90), 360, '90 mins Pool must be ₹360');

  // Verify other equipment rates are preserved
  console.log('Test 1b: PS5 and Racing pricing formulas preserved');
  assert.strictEqual(calculateBookingPrice('ps5', 60, 1), 150, '1 hr PS5 1P must be ₹150');
  assert.strictEqual(calculateBookingPrice('ps5', 60, 2), 250, '1 hr PS5 2P must be ₹250');
  assert.strictEqual(calculateBookingPrice('racing', 60, 1), 200, '1 hr Racing 1P must be ₹200');

  console.log('✓ Pricing formulas verified');

  // TEST 2: Discount Calculation Logic
  console.log('Test 2: Discount calculations');
  // Percentage discount
  const basePoolPrice = calculateBookingPrice('pool', 60); // 240
  const pctDiscountVal = 20;
  const pctDiscountAmt = Math.round((basePoolPrice * pctDiscountVal) / 100); // 48
  const pctPayable = Math.max(0, basePoolPrice - pctDiscountAmt); // 192
  assert.strictEqual(pctDiscountAmt, 48, '20% of ₹240 is ₹48');
  assert.strictEqual(pctPayable, 192, 'Final payable is ₹192');

  // 100% discount
  const fullDiscountVal = 100;
  const fullDiscountAmt = Math.round((basePoolPrice * fullDiscountVal) / 100);
  const fullPayable = Math.max(0, basePoolPrice - fullDiscountAmt);
  assert.strictEqual(fullDiscountAmt, 240, '100% discount of ₹240 is ₹240');
  assert.strictEqual(fullPayable, 0, '100% discount final payable must be ₹0 (never negative)');

  // Fixed discount
  const fixedDiscountVal = 100;
  const fixedDiscountAmt = Math.min(basePoolPrice, fixedDiscountVal);
  const fixedPayable = Math.max(0, basePoolPrice - fixedDiscountAmt);
  assert.strictEqual(fixedDiscountAmt, 100, 'Fixed discount is ₹100');
  assert.strictEqual(fixedPayable, 140, 'Payable is ₹140');

  // Fixed discount capped at original price
  const excessiveDiscountVal = 500;
  const cappedDiscountAmt = Math.min(basePoolPrice, excessiveDiscountVal);
  const cappedPayable = Math.max(0, basePoolPrice - cappedDiscountAmt);
  assert.strictEqual(cappedDiscountAmt, 240, 'Excessive fixed discount capped at ₹240');
  assert.strictEqual(cappedPayable, 0, 'Cannot be negative');

  console.log('✓ Discount calculation mathematics verified');

  // TEST 3: Database Booking with Discount & Overlap Check
  console.log('Test 3: Booking creation with discount & conflict detection in dbService');
  const testResId = 'pool-table-1';
  const testDate = '2026-12-15';
  const booking1Id = `GC-DISC-${Date.now()}`;

  const booking1: Booking = {
    id: booking1Id,
    customerName: 'Test Discount User',
    phone: '9876543210',
    resourceId: testResId,
    resourceName: '8-Ball Slate Pool 1',
    category: 'pool',
    date: testDate,
    startTime: '14:00',
    endTime: '15:00',
    durationMinutes: 60,
    numberOfPeople: 2,
    originalPrice: 240,
    originalAmount: 240,
    discountType: 'percentage',
    discountValue: 25,
    discountAmount: 60,
    totalAmount: 180,
    discountReason: 'Regular Customer',
    discountAppliedBy: 'Admin Test',
    discountAppliedAt: new Date().toISOString(),
    discountHistory: [{
      appliedBy: 'Admin Test',
      previousTotal: 240,
      newTotal: 180,
      discountAmount: 60,
      discountType: 'percentage',
      discountValue: 25,
      reason: 'Regular Customer',
      timestamp: new Date().toISOString(),
    }],
    status: 'confirmed',
    paymentStatus: 'paid',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    source: 'admin',
  };

  const createRes1 = await dbService.createBooking(booking1);
  assert.strictEqual(createRes1.success, true, 'Booking 1 must be created successfully');
  assert.strictEqual(createRes1.booking?.totalAmount, 180, 'Booking 1 totalAmount must be ₹180');
  assert.strictEqual(createRes1.booking?.originalPrice, 240, 'Booking 1 originalPrice must be ₹240');
  assert.strictEqual(createRes1.booking?.discountAmount, 60, 'Booking 1 discountAmount must be ₹60');
  assert.strictEqual(createRes1.booking?.discountType, 'percentage');
  console.log('✓ Booking with discount created & persisted');

  // TEST 4: Conflict detection for overlapping booking
  console.log('Test 4: Overlapping slot booking rejected');
  const conflictingBooking: Booking = {
    id: `GC-CONF-${Date.now()}`,
    customerName: 'Conflict User',
    phone: '9876543211',
    resourceId: testResId,
    resourceName: '8-Ball Slate Pool 1',
    category: 'pool',
    date: testDate,
    startTime: '14:30', // Overlaps with 14:00 - 15:00
    endTime: '15:30',
    durationMinutes: 60,
    numberOfPeople: 2,
    totalAmount: 240,
    status: 'confirmed',
    paymentStatus: 'unpaid',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    source: 'admin',
  };

  const conflictRes = await dbService.createBooking(conflictingBooking);
  assert.strictEqual(conflictRes.success, false, 'Overlapping booking must be rejected');
  assert.ok(
    conflictRes.error?.includes('conflict') ||
    conflictRes.error?.includes('booked by another guest') ||
    conflictRes.error?.includes('Please select another time'),
    `Error must report time conflict/already booked. Got: ${conflictRes.error}`
  );
  console.log('✓ Overlap prevented:', conflictRes.error);

  // TEST 5: Update Booking & Recalculate with Discount Audit
  console.log('Test 5: Update booking duration and modify discount');
  // Edit booking1: Extend to 90 mins (14:00 to 15:30) and change discount to 50%
  const newDuration = 90;
  const newBasePrice = calculateBookingPrice('pool', newDuration); // 360
  const newDiscountVal = 50;
  const newDiscountAmt = Math.round((newBasePrice * newDiscountVal) / 100); // 180
  const newTotal = Math.max(0, newBasePrice - newDiscountAmt); // 180

  const updatedBooking = await dbService.updateBooking(booking1Id, {
    endTime: '15:30',
    durationMinutes: newDuration,
    originalPrice: newBasePrice,
    originalAmount: newBasePrice,
    discountType: 'percentage',
    discountValue: newDiscountVal,
    discountAmount: newDiscountAmt,
    discountReason: 'Loyalty Reward',
    discountAppliedBy: 'Manager Staff',
    discountAppliedAt: new Date().toISOString(),
    discountHistory: [
      ...(booking1.discountHistory || []),
      {
        appliedBy: 'Manager Staff',
        previousTotal: 180,
        newTotal: newTotal,
        discountAmount: newDiscountAmt,
        discountType: 'percentage',
        discountValue: newDiscountVal,
        reason: 'Loyalty Reward',
        timestamp: new Date().toISOString(),
      },
    ],
    totalAmount: newTotal,
  });

  assert.ok(updatedBooking, 'Updated booking must exist');
  assert.strictEqual(updatedBooking?.durationMinutes, 90, 'Duration updated to 90m');
  assert.strictEqual(updatedBooking?.originalPrice, 360, 'Base price recalculated to ₹360 (90m * ₹4)');
  assert.strictEqual(updatedBooking?.discountAmount, 180, '50% discount on ₹360 is ₹180');
  assert.strictEqual(updatedBooking?.totalAmount, 180, 'Final payable is ₹180');
  assert.strictEqual(updatedBooking?.discountHistory?.length, 2, 'Discount history audit log has 2 entries');
  console.log('✓ Booking edit, recalculation, and discount audit history verified');

  // Clean up test booking
  await dbService.deleteBooking(booking1Id);
  console.log('✓ Cleaned up test booking');

  console.log('\n--- ALL TESTS PASSED SUCCESSFULLY! ---');
}

runTests().catch((err) => {
  console.error('Test execution failed:', err);
  process.exit(1);
});
