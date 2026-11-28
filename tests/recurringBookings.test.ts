import assert from 'assert';
import http from 'http';
import app from '../server/index';
import { dbService } from '../server/db';
import { config } from '../server/config';
import { getNowInKolkata, addDaysToDate } from '../server/utils/timezone';

const TEST_PORT = 5098;
let server: http.Server;
const BASE_URL = `http://localhost:${TEST_PORT}`;
const ADMIN_PASSCODE = config.adminPasscode || 'giocasa2025';

function request(
  method: string,
  path: string,
  options: {
    headers?: Record<string, string>;
    body?: any;
  } = {}
): Promise<{ status: number; headers: http.IncomingHttpHeaders; body: any }> {
  return new Promise((resolve, reject) => {
    const url = new URL(path, BASE_URL);
    const reqHeaders: Record<string, string> = {
      ...options.headers,
    };

    let postData: string | undefined;
    if (options.body !== undefined) {
      postData = typeof options.body === 'string' ? options.body : JSON.stringify(options.body);
      if (!reqHeaders['Content-Type']) {
        reqHeaders['Content-Type'] = 'application/json';
      }
      reqHeaders['Content-Length'] = Buffer.byteLength(postData).toString();
    }

    const req = http.request(
      url,
      {
        method,
        headers: reqHeaders,
      },
      (res) => {
        let raw = '';
        res.on('data', (chunk) => {
          raw += chunk;
        });
        res.on('end', () => {
          let parsed = raw;
          try {
            parsed = JSON.parse(raw);
          } catch {}
          resolve({
            status: res.statusCode || 500,
            headers: res.headers,
            body: parsed,
          });
        });
      }
    );

    req.on('error', reject);

    if (postData) {
      req.write(postData);
    }
    req.end();
  });
}

function authHeaders(): Record<string, string> {
  return {
    'x-admin-passcode': ADMIN_PASSCODE,
    Authorization: `Bearer ${ADMIN_PASSCODE}`,
  };
}

async function runTests() {
  console.log('\n======================================================');
  console.log('🧪 Starting Recurring Bookings & Regular Customers Tests');
  console.log('======================================================\n');

  let passed = 0;
  let failed = 0;

  async function test(name: string, fn: () => Promise<void>) {
    try {
      await fn();
      console.log(`  ✅ PASS: ${name}`);
      passed++;
    } catch (err: any) {
      console.error(`  ❌ FAIL: ${name}`);
      console.error(`     Error: ${err.message}`);
      failed++;
    }
  }

  // 1. Start test server
  await new Promise<void>((resolve) => {
    server = app.listen(TEST_PORT, '0.0.0.0', async () => {
      await dbService.init();
      resolve();
    });
  });

  const today = getNowInKolkata().dateStr;
  const tomorrow = addDaysToDate(today, 1);
  const dayAfterTomorrow = addDaysToDate(today, 2);
  let createdScheduleId = '';

  // Clean up any test schedules and test bookings from previous runs
  const existingSchedules = await dbService.getRecurringSchedules();
  for (const s of existingSchedules) {
    if (s.customerName.includes('Aarav Sharma') || s.phone === '9876543210') {
      await dbService.deleteRecurringSchedule(s.id);
    }
  }
  const dbAny = dbService as any;
  if (dbAny.isMongoConnected && dbAny.db) {
    await dbAny.db.collection('bookings').deleteMany({
      $or: [
        { phone: '9876543210' },
        { customerPhone: '9876543210' },
        { customerName: { $regex: 'Aarav Sharma', $options: 'i' } },
      ],
    });
  }

  try {
    // Test 1: Require Admin Auth
    await test('Unauthenticated request to recurring schedules returns 401', async () => {
      const res = await request('GET', '/api/admin/recurring-schedules');
      assert.strictEqual(res.status, 401);
    });

    // Test 2: Validation of required fields
    await test('POST /api/admin/recurring-schedules rejects invalid input', async () => {
      // Missing name
      const res1 = await request('POST', '/api/admin/recurring-schedules', {
        headers: authHeaders(),
        body: { phone: '9876543210', resourceId: 'ps5-1', startTime: '19:00', endTime: '20:00' },
      });
      assert.strictEqual(res1.status, 400);

      // Invalid phone
      const res2 = await request('POST', '/api/admin/recurring-schedules', {
        headers: authHeaders(),
        body: { customerName: 'Test', phone: '123', resourceId: 'ps5-1', startTime: '19:00', endTime: '20:00' },
      });
      assert.strictEqual(res2.status, 400);

      // End time before start time
      const res3 = await request('POST', '/api/admin/recurring-schedules', {
        headers: authHeaders(),
        body: { customerName: 'Test', phone: '9876543210', resourceId: 'ps5-1', startTime: '20:00', endTime: '19:00' },
      });
      assert.strictEqual(res3.status, 400);
    });

    // Test 3: Successfully create daily recurring schedule
    await test('POST /api/admin/recurring-schedules creates active schedule with 14-day auto-generated bookings', async () => {
      const payload = {
        customerName: 'Aarav Sharma (Regular VIP)',
        phone: '9876543210',
        resourceId: 'ps5-1',
        resourceName: 'PS5 Pro - Station 1',
        startTime: '19:00',
        endTime: '20:00',
        frequency: 'daily',
        selectedDays: ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'],
        startDate: today,
        agreedPrice: 240,
        discountType: 'fixed',
        discountValue: 40,
        notes: 'Plays FIFA/FC25 daily, controller 2 preferred',
      };

      const res = await request('POST', '/api/admin/recurring-schedules', {
        headers: authHeaders(),
        body: payload,
      });

      assert.strictEqual(res.status, 201);
      assert.strictEqual(res.body.success, true);
      assert.ok(res.body.data.id, 'Schedule ID should be generated');
      assert.strictEqual(res.body.data.customerName, payload.customerName);
      assert.strictEqual(res.body.data.status, 'active');
      createdScheduleId = res.body.data.id;
    });

    // Test 4: Verify schedule retrieval and linked bookings
    await test('GET /api/admin/recurring-schedules/:id returns schedule and linked bookings', async () => {
      const res = await request('GET', `/api/admin/recurring-schedules/${createdScheduleId}`, {
        headers: authHeaders(),
      });

      assert.strictEqual(res.status, 200);
      assert.strictEqual(res.body.success, true);
      assert.strictEqual(res.body.data.id, createdScheduleId);

      const linked = res.body.data.linkedBookings;
      assert.ok(Array.isArray(linked), 'linkedBookings should be an array');
      assert.ok(linked.length >= 10, `Expected at least 10 generated bookings, got ${linked.length}`);

      // Verify today's booking
      const todayBooking = linked.find((b: any) => b.date === today);
      assert.ok(todayBooking, "Today's booking should exist");
      assert.strictEqual(todayBooking.startTime, '19:00');
      assert.strictEqual(todayBooking.resourceId, 'ps5-1');
      assert.strictEqual(todayBooking.status, 'confirmed');
      assert.strictEqual(todayBooking.attendanceStatus, 'scheduled');
      assert.strictEqual(todayBooking.isRecurring, true);
      assert.strictEqual(todayBooking.recurringScheduleId, createdScheduleId);
    });

    // Test 5: Verify slot is blocked/unavailable for conflicting bookings
    await test('Recurring booking reserves slot: slot is unavailable for other bookings', async () => {
      const isAvailable = await dbService.isSlotAvailable('ps5-1', today, '19:00', 60);
      assert.strictEqual(isAvailable, false, 'Slot 19:00-20:00 on ps5-1 should be occupied');
    });

    // Test 6: Occurrence Action - Mark Arrived
    await test('POST .../occurrences/:date/action with "arrived" updates attendance to arrived', async () => {
      const res = await request(
        'POST',
        `/api/admin/recurring-schedules/${createdScheduleId}/occurrences/${today}/action`,
        {
          headers: authHeaders(),
          body: { action: 'arrived' },
        }
      );

      assert.strictEqual(res.status, 200);
      assert.strictEqual(res.body.success, true);
      assert.strictEqual(res.body.data.booking.attendanceStatus, 'arrived');
    });

    // Test 7: Independent Occurrence Action - Not Coming Today (Cancel & Free Slot Immediately)
    await test('POST .../occurrences/:date/action with "not_coming" cancels only that day and releases slot', async () => {
      // Before: tomorrow's slot should be occupied
      const beforeAvail = await dbService.isSlotAvailable('ps5-1', tomorrow, '19:00', 60);
      assert.strictEqual(beforeAvail, false, 'Tomorrow slot should initially be occupied');

      // Act: Customer calls to cancel tomorrow's occurrence
      const res = await request(
        'POST',
        `/api/admin/recurring-schedules/${createdScheduleId}/occurrences/${tomorrow}/action`,
        {
          headers: authHeaders(),
          body: { action: 'not_coming', notes: 'Out of town for 1 day' },
        }
      );

      assert.strictEqual(res.status, 200);
      assert.strictEqual(res.body.success, true);
      assert.strictEqual(res.body.data.booking.status, 'cancelled');
      assert.strictEqual(res.body.data.booking.attendanceStatus, 'not_coming');

      // After: tomorrow's slot on ps5-1 must now be immediately AVAILABLE for other guests!
      const afterAvail = await dbService.isSlotAvailable('ps5-1', tomorrow, '19:00', 60);
      assert.strictEqual(afterAvail, true, 'Tomorrow slot must be freed immediately for public/walk-in guests');

      // Verify the day after tomorrow remains confirmed and intact!
      const details = await dbService.getRecurringScheduleById(createdScheduleId);
      assert.strictEqual(details?.status, 'active', 'Recurring schedule must remain active');

      const linked = await dbService.getRecurringScheduleLinkedBookings(createdScheduleId);
      const dayAfterBooking = linked.find((b) => b.date === dayAfterTomorrow);
      assert.ok(dayAfterBooking, 'Day after tomorrow booking must still exist');
      assert.strictEqual(dayAfterBooking.status, 'confirmed', 'Day after tomorrow booking must remain confirmed');
    });

    // Test 8: Edit recurring schedule timing with future synchronization
    await test('PUT /api/admin/recurring-schedules/:id updates schedule and syncs future bookings', async () => {
      const res = await request('PUT', `/api/admin/recurring-schedules/${createdScheduleId}`, {
        headers: authHeaders(),
        body: {
          startTime: '19:30',
          endTime: '20:30',
          applyToFutureBookings: true,
        },
      });

      assert.strictEqual(res.status, 200);
      assert.strictEqual(res.body.success, true);
      assert.strictEqual(res.body.data.startTime, '19:30');
      assert.strictEqual(res.body.data.endTime, '20:30');

      // Verify that future bookings (e.g. day after tomorrow) updated to 19:30
      const linked = await dbService.getRecurringScheduleLinkedBookings(createdScheduleId);
      const dayAfterBooking = linked.find((b) => b.date === dayAfterTomorrow);
      assert.ok(dayAfterBooking);
      assert.strictEqual(dayAfterBooking.startTime, '19:30', 'Future booking start time should update to 19:30');
    });

    // Test 9: Pause schedule (releases future slots)
    await test('PATCH /api/admin/recurring-schedules/:id/status pauses schedule and releases future uncompleted slots', async () => {
      const res = await request(
        'PATCH',
        `/api/admin/recurring-schedules/${createdScheduleId}/status`,
        {
          headers: authHeaders(),
          body: { status: 'paused' },
        }
      );

      assert.strictEqual(res.status, 200);
      assert.strictEqual(res.body.success, true);
      assert.strictEqual(res.body.data.status, 'paused');

      // Day after tomorrow slot should now be released
      const avail = await dbService.isSlotAvailable('ps5-1', dayAfterTomorrow, '19:30', 60);
      assert.strictEqual(avail, true, 'Slot should be freed when schedule is paused');
    });

    // Test 10: Resume schedule (regenerates future slots)
    await test('PATCH /api/admin/recurring-schedules/:id/status resumes schedule and regenerates slots', async () => {
      const res = await request(
        'PATCH',
        `/api/admin/recurring-schedules/${createdScheduleId}/status`,
        {
          headers: authHeaders(),
          body: { status: 'active' },
        }
      );

      assert.strictEqual(res.status, 200);
      assert.strictEqual(res.body.success, true);
      assert.strictEqual(res.body.data.status, 'active');

      // Slot should be re-reserved
      const avail = await dbService.isSlotAvailable('ps5-1', dayAfterTomorrow, '19:30', 60);
      assert.strictEqual(avail, false, 'Slot should be re-reserved upon resume');
    });

    // Test 11: Idempotency (multiple runs do not duplicate bookings)
    await test('Triggering generation multiple times is idempotent with 0 duplicate bookings', async () => {
      const genRes1 = await request('POST', '/api/admin/recurring-schedules/generate', {
        headers: authHeaders(),
        body: { daysAhead: 14 },
      });
      assert.strictEqual(genRes1.status, 200);

      const genRes2 = await request('POST', '/api/admin/recurring-schedules/generate', {
        headers: authHeaders(),
        body: { daysAhead: 14 },
      });
      assert.strictEqual(genRes2.status, 200);
      assert.strictEqual(genRes2.body.data.generatedCount, 0, 'Second run should generate 0 duplicates');
    });

    // Test 12: Delete schedule permanently
    await test('DELETE /api/admin/recurring-schedules/:id deletes schedule and cancels future bookings', async () => {
      const res = await request('DELETE', `/api/admin/recurring-schedules/${createdScheduleId}`, {
        headers: authHeaders(),
      });

      assert.strictEqual(res.status, 200);
      assert.strictEqual(res.body.success, true);

      // Verify schedule is gone
      const getRes = await request('GET', `/api/admin/recurring-schedules/${createdScheduleId}`, {
        headers: authHeaders(),
      });
      assert.strictEqual(getRes.status, 404);

      // Verify future slot is released
      const avail = await dbService.isSlotAvailable('ps5-1', dayAfterTomorrow, '19:30', 60);
      assert.strictEqual(avail, true, 'Slot should be freed after schedule deletion');
    });
  } finally {
    // Teardown
    await new Promise<void>((resolve) => {
      server.close(() => resolve());
    });
  }

  console.log('\n------------------------------------------------------');
  console.log(`Total: ${passed + failed} | Passed: ${passed} | Failed: ${failed}`);
  console.log('------------------------------------------------------\n');

  if (failed > 0) {
    process.exit(1);
  }
}

runTests().catch((err) => {
  console.error('Fatal test error:', err);
  process.exit(1);
});
