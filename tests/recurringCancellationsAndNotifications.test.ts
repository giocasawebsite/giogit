import assert from 'assert';
import express from 'express';
import http from 'http';
import fs from 'fs';
import os from 'os';
import path from 'path';

// Isolate both MongoDB database and file store BEFORE importing server modules
const testRunId = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
const TEST_DB_NAME = `gc_rec_${testRunId}`;
const TEST_DATA_DIR = path.join(os.tmpdir(), `giocasa-recurring-test-${testRunId}`);
fs.mkdirSync(TEST_DATA_DIR, { recursive: true });
process.env.MONGODB_DB_NAME = TEST_DB_NAME;
process.env.GIOCASA_DATA_DIR = TEST_DATA_DIR;

const { config } = await import('../server/config');
config.dbName = TEST_DB_NAME;

const { dbService } = await import('../server/db');
const { recurringBookingService } = await import('../server/services/recurringBookingService');
const { pushNotificationService } = await import('../server/services/pushNotification');
const { default: adminRecurringRouter } = await import('../server/routes/adminRecurring');
const { default: adminRouter } = await import('../server/routes/admin');
const { default: bookingsRouter } = await import('../server/routes/bookings');
const { addDaysToDate, getDayOfWeekFromDate, getNowInKolkata } = await import('../server/utils/timezone');

async function req(
  server: http.Server,
  method: string,
  urlPath: string,
  body?: any,
  headers: Record<string, string> = {}
): Promise<{ status: number; body: any }> {
  return new Promise((resolve, reject) => {
    const addr = server.address() as any;
    const data = body !== undefined ? JSON.stringify(body) : undefined;
    const options: http.RequestOptions = {
      hostname: '127.0.0.1',
      port: addr.port,
      path: urlPath,
      method,
      headers: {
        'Content-Type': 'application/json',
        ...headers,
        ...(data ? { 'Content-Length': Buffer.byteLength(data) } : {}),
      },
    };
    const r = http.request(options, (res) => {
      let raw = '';
      res.on('data', (chunk) => (raw += chunk));
      res.on('end', () => {
        try {
          resolve({ status: res.statusCode || 0, body: JSON.parse(raw) });
        } catch {
          resolve({ status: res.statusCode || 0, body: raw });
        }
      });
    });
    r.on('error', reject);
    if (data) r.write(data);
    r.end();
  });
}

async function runTests() {
  console.log(`\n🧪 Running Isolated Recurring Cancellations & Notifications Regression Suite`);
  console.log(`   Isolated DB: ${TEST_DB_NAME}`);

  let server: http.Server | null = null;
  const dbAny = dbService as any;

  try {
    await dbService.init();
    await dbService.reconcileRecurringExceptionsAndKeys();

    assert.ok(dbAny.isMongoConnected && dbAny.db, 'Expected real MongoDB connection for regression tests');

    const app = express();
    app.use(express.json());
    app.use('/api/bookings', bookingsRouter);
    app.use('/api/admin/recurring-schedules', adminRecurringRouter);
    app.use('/api/admin', adminRouter);

    server = await new Promise<http.Server>((resolve) => {
      const s = app.listen(0, () => resolve(s));
    });

    const adminHeaders = { 'x-admin-passcode': config.adminPasscode };
    const { dateStr: today } = getNowInKolkata();
    const d1 = addDaysToDate(today, 1);
    const d2 = addDaysToDate(today, 2);
    const d3 = addDaysToDate(today, 3);
    const d4 = addDaysToDate(today, 4);

    let passed = 0;
    let failed = 0;

    async function test(name: string, fn: () => Promise<void>) {
      try {
        await fn();
        console.log(`  ✅ PASS: ${name}`);
        passed++;
      } catch (err: any) {
        console.error(`  ❌ FAIL: ${name}\n     ${err?.stack || err}`);
        failed++;
      }
    }
    let table1ScheduleId = '';

    await test('1. Table 1 (8:30 PM – 9:30 PM): Booking cancellation persists permanently across scheduler cycles & backend restart', async () => {
      const createRes = await req(
        server,
        'POST',
        '/api/admin/recurring-schedules',
        {
          customerName: 'Upkar Regression',
          phone: '9876543201',
          resourceId: 'pool-table-1',
          startTime: '20:30',
          endTime: '21:30',
          frequency: 'daily',
          selectedDays: ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'],
          startDate: today,
          agreedPrice: 240,
          notes: 'Table 1 evening regression check',
        },
        adminHeaders
      );
      assert.strictEqual(createRes.status, 201, `Expected 201 creating schedule, got ${createRes.status}`);
      table1ScheduleId = createRes.body.data.id;

      // Verify D1 occurrence was generated on pool-table-1 20:30-21:30 and slot is reserved
      const linkedInitial = await dbService.getRecurringScheduleLinkedBookings(table1ScheduleId);
      const d1Booking = linkedInitial.find((b) => b.date === d1);
      assert.ok(d1Booking, 'D1 occurrence should exist after schedule creation');
      assert.strictEqual(d1Booking.resourceId, 'pool-table-1');
      assert.strictEqual(d1Booking.startTime, '20:30');
      assert.strictEqual(d1Booking.endTime, '21:30');
      assert.strictEqual(d1Booking.status, 'confirmed');
      assert.ok(d1Booking.recurringOccurrenceKey, 'recurringOccurrenceKey should be stored on booking');

      const beforeAvail = await dbService.isSlotAvailable('pool-table-1', d1, '20:30', 60);
      assert.strictEqual(beforeAvail, false, 'Table 1 20:30-21:30 on D1 must initially be unavailable');

      // Cancel D1 via Bookings Management route (PATCH /api/admin/bookings/:id)
      const patchRes = await req(
        server,
        'PATCH',
        `/api/admin/bookings/${encodeURIComponent(d1Booking.id)}`,
        { status: 'cancelled', cancellationReason: 'Client cancelled from Bookings tab' },
        adminHeaders
      );
      assert.strictEqual(patchRes.status, 200, 'PATCH booking status cancelled must return 200');
      assert.strictEqual(patchRes.body.data.status, 'cancelled');
      assert.strictEqual(patchRes.body.data.cancellationSource, 'occurrence');

      // Verify slot becomes immediately available to public/manual booking
      const afterAvail = await dbService.isSlotAvailable('pool-table-1', d1, '20:30', 60);
      assert.strictEqual(afterAvail, true, 'Cancelled occurrence slot on Table 1 must immediately become available');

      // Verify parent schedule permanently stores cancellation exception for D1
      const parentAfterCancel = await dbService.getRecurringScheduleById(table1ScheduleId);
      assert.ok(parentAfterCancel?.cancelledDates?.includes(d1), 'Parent schedule cancelledDates must include D1');
      assert.ok(
        parentAfterCancel?.occurrenceExceptions?.some((ex) => ex.date === d1 && ex.status === 'cancelled'),
        'Parent schedule occurrenceExceptions must record D1'
      );

      // Run multiple scheduler cycles + concurrent duplicate cycles
      await recurringBookingService.triggerGeneration();
      await recurringBookingService.triggerGeneration();
      await Promise.all([
        recurringBookingService.triggerGeneration(),
        recurringBookingService.triggerGeneration(),
      ]);

      const docsAfterCycles = await dbAny.db
        .collection('bookings')
        .find({ recurringScheduleId: table1ScheduleId, date: d1 })
        .toArray();
      assert.strictEqual(docsAfterCycles.length, 1, 'D1 must have exactly 1 booking doc (no regeneration)');
      assert.strictEqual(docsAfterCycles[0].status, 'cancelled', 'D1 booking must stay cancelled');

      // Simulate full backend restart (close DB, stop scheduler, re-init DB & reconciliation, trigger generation)
      recurringBookingService.stopScheduler();
      await dbService.close();
      await dbService.init();
      await dbService.reconcileRecurringExceptionsAndKeys();
      await recurringBookingService.triggerGeneration();

      const docsAfterRestart = await dbAny.db
        .collection('bookings')
        .find({ recurringScheduleId: table1ScheduleId, date: d1 })
        .toArray();
      assert.strictEqual(docsAfterRestart.length, 1, 'After backend restart, cancelled D1 must never regenerate');
      assert.strictEqual(docsAfterRestart[0].status, 'cancelled');

      const d2AfterRestart = await dbAny.db
        .collection('bookings')
        .find({ recurringScheduleId: table1ScheduleId, date: d2 })
        .toArray();
      assert.strictEqual(d2AfterRestart.length, 1, 'Valid future date D2 must stay intact');
      assert.strictEqual(d2AfterRestart[0].status, 'confirmed');
    });

    await test('2. Regular Customers Not Coming + Repeated Cancellation is Idempotent (0 duplicates, 0 extra notifications)', async () => {
      // Cancel D2 twice via Regular Customers occurrence action endpoint
      const firstCancel = await req(
        server,
        'POST',
        `/api/admin/recurring-schedules/${encodeURIComponent(table1ScheduleId)}/occurrences/${d2}/action`,
        { action: 'not_coming', notes: 'Called ahead' },
        adminHeaders
      );
      assert.strictEqual(firstCancel.status, 200);
      assert.strictEqual(firstCancel.body.data.booking.status, 'cancelled');
      assert.strictEqual(firstCancel.body.data.booking.attendanceStatus, 'not_coming');

      const secondCancel = await req(
        server,
        'POST',
        `/api/admin/recurring-schedules/${encodeURIComponent(table1ScheduleId)}/occurrences/${d2}/action`,
        { action: 'cancelled', notes: 'Clicked twice by mistake' },
        adminHeaders
      );
      assert.strictEqual(secondCancel.status, 200);
      assert.strictEqual(secondCancel.body.alreadyCancelled, true, 'Second cancellation should detect alreadyCancelled');

      const d2Docs = await dbAny.db
        .collection('bookings')
        .find({ recurringScheduleId: table1ScheduleId, date: d2 })
        .toArray();
      assert.strictEqual(d2Docs.length, 1, 'Repeated cancellation must never create duplicate booking docs');

      const d2Notifs = await dbAny.db
        .collection('admin_notifications')
        .find({ recurringScheduleId: table1ScheduleId, notificationKind: 'recurring_occurrence_cancelled', date: d2 })
        .toArray();
      assert.strictEqual(d2Notifs.length, 1, 'Repeated cancellation of same date must produce only 1 notification');

      // Also verify deleting D3 directly still permanently protects D3 from regeneration
      const d3Booking = await dbAny.db
        .collection('bookings')
        .findOne({ recurringScheduleId: table1ScheduleId, date: d3 });
      assert.ok(d3Booking);
      const delRes = await req(server, 'DELETE', `/api/admin/bookings/${encodeURIComponent(d3Booking.id)}`, undefined, adminHeaders);
      assert.strictEqual(delRes.status, 200);
      await recurringBookingService.triggerGeneration();
      const d3After = await dbAny.db
        .collection('bookings')
        .find({ recurringScheduleId: table1ScheduleId, date: d3 })
        .toArray();
      assert.strictEqual(d3After.length, 0, 'Deleted recurring date D3 must remain permanently excluded from regeneration');
    });

    await test('3. Pause & Resume keeps D1/D2/D3 cancelled while restoring D4; Cancelling entire schedule stops generation & preserves history', async () => {
      const pauseRes = await req(
        server,
        'PATCH',
        `/api/admin/recurring-schedules/${encodeURIComponent(table1ScheduleId)}/status`,
        { status: 'paused' },
        adminHeaders
      );
      assert.strictEqual(pauseRes.status, 200);

      // Historical D4 row must NOT be deleted when paused
      const d4Paused = await dbAny.db
        .collection('bookings')
        .find({ recurringScheduleId: table1ScheduleId, date: d4 })
        .toArray();
      assert.strictEqual(d4Paused.length, 1, 'Paused schedule must preserve booking doc (not deleteMany)');
      assert.strictEqual(d4Paused[0].status, 'cancelled');
      assert.strictEqual(d4Paused[0].cancellationSource, 'schedule_paused');

      // Generating while paused does nothing
      const whilePausedGen = await recurringBookingService.triggerGeneration();
      assert.strictEqual(whilePausedGen.generatedCount, 0, 'Paused schedule must generate 0 bookings');

      // Resume schedule: D4 gets reserved again, while cancelled D1, D2, D3 must NEVER return!
      const resumeRes = await req(
        server,
        'PATCH',
        `/api/admin/recurring-schedules/${encodeURIComponent(table1ScheduleId)}/status`,
        { status: 'active' },
        adminHeaders
      );
      assert.strictEqual(resumeRes.status, 200);

      const d4Resumed = await dbAny.db
        .collection('bookings')
        .find({ recurringScheduleId: table1ScheduleId, date: d4, status: 'confirmed' })
        .toArray();
      assert.strictEqual(d4Resumed.length, 1, 'Resumed schedule must restore un-cancelled future date D4');

      const d1Confirmed = await dbAny.db
        .collection('bookings')
        .find({ recurringScheduleId: table1ScheduleId, date: d1, status: 'confirmed' })
        .toArray();
      assert.strictEqual(d1Confirmed.length, 0, 'Resumed schedule must NEVER restore cancelled occurrence D1');

      const d2Confirmed = await dbAny.db
        .collection('bookings')
        .find({ recurringScheduleId: table1ScheduleId, date: d2, status: 'confirmed' })
        .toArray();
      assert.strictEqual(d2Confirmed.length, 0, 'Resumed schedule must NEVER restore skipped occurrence D2');

      // Cancel entire schedule (status: 'cancelled' -> 'ended')
      const bookingCountBeforeCancel = await dbAny.db
        .collection('bookings')
        .countDocuments({ recurringScheduleId: table1ScheduleId });

      const cancelSchRes = await req(
        server,
        'PATCH',
        `/api/admin/recurring-schedules/${encodeURIComponent(table1ScheduleId)}/status`,
        { status: 'cancelled' },
        adminHeaders
      );
      assert.strictEqual(cancelSchRes.status, 200);
      assert.strictEqual(cancelSchRes.body.data.status, 'ended');

      const bookingCountAfterCancel = await dbAny.db
        .collection('bookings')
        .countDocuments({ recurringScheduleId: table1ScheduleId });
      assert.strictEqual(
        bookingCountAfterCancel,
        bookingCountBeforeCancel,
        'Cancelling entire recurring schedule must preserve all historical booking records'
      );

      await recurringBookingService.triggerGeneration();
      const confirmedAfterEnded = await dbAny.db
        .collection('bookings')
        .countDocuments({ recurringScheduleId: table1ScheduleId, status: 'confirmed' });
      assert.strictEqual(confirmedAfterEnded, 0, 'Ended/cancelled recurring schedule must stop all future generation');
    });

    await test('4. Consolidated Notifications: EXACT 1 notification per Recurring Create (13 occurrences), Update, Occurrence Cancel & Schedule Cancel + Individual Booking preserved', async () => {
      // Find an endDate starting from today that produces EXACTLY 13 Mon/Wed/Fri occurrences on Table 1
      let mwfCount = 0;
      let mwfEndDate = today;
      for (let off = 0; off <= 45; off++) {
        const candidate = addDaysToDate(today, off);
        const dow = getDayOfWeekFromDate(candidate);
        if (['mon', 'wed', 'fri'].includes(dow)) {
          mwfCount++;
          if (mwfCount === 13) {
            mwfEndDate = candidate;
            break;
          }
        }
      }
      assert.strictEqual(mwfCount, 13, 'Test helper should locate exact 13 MWF endDate');

      const sahilRes = await req(
        server,
        'POST',
        '/api/admin/recurring-schedules',
        {
          customerName: 'Sahil',
          phone: '9876500111',
          resourceId: 'pool-table-1',
          startTime: '20:30',
          endTime: '21:30',
          frequency: 'selected_days',
          selectedDays: ['mon', 'wed', 'fri'],
          startDate: today,
          endDate: mwfEndDate,
          agreedPrice: 200,
        },
        adminHeaders
      );
      assert.strictEqual(sahilRes.status, 201);
      const sahilScheduleId = sahilRes.body.data.id;

      // Verify 13 individual bookings were created in bookings collection
      const sahilBookings = await dbService.getRecurringScheduleLinkedBookings(sahilScheduleId);
      assert.strictEqual(sahilBookings.length, 13, `Expected 13 generated occurrences, got ${sahilBookings.length}`);

      // Verify EXACTLY ONE consolidated admin notification was created for the 13 occurrences!
      const notifsAfterCreate = await dbAny.db
        .collection('admin_notifications')
        .find({ recurringScheduleId: sahilScheduleId })
        .toArray();
      assert.strictEqual(
        notifsAfterCreate.length,
        1,
        `Expected exactly 1 consolidated notification for 13 occurrences, got ${notifsAfterCreate.length}`
      );
      const nCreate = notifsAfterCreate[0];
      assert.strictEqual(nCreate.title, 'New Recurring Booking');
      assert.strictEqual(nCreate.notificationKind, 'recurring_created');
      assert.strictEqual(nCreate.occurrenceCount, 13);
      assert.strictEqual(nCreate.actionUrl, `/#/admin?adminTab=recurring&scheduleId=${encodeURIComponent(sahilScheduleId)}`);
      assert.ok(nCreate.details.includes('Customer: Sahil'));
      assert.ok(nCreate.details.includes('Equipment: 8 Ball Table 1'));
      assert.ok(nCreate.details.includes('Time: 8:30 PM – 9:30 PM'));
      assert.ok(nCreate.details.includes('Schedule: Every Monday, Wednesday and Friday'));
      assert.ok(nCreate.details.includes('Occurrences created: 13'));

      // Re-running scheduler cycles must NEVER add duplicate creation notifications
      await recurringBookingService.triggerGeneration();
      const notifsAfterScheduler = await dbAny.db
        .collection('admin_notifications')
        .find({ recurringScheduleId: sahilScheduleId })
        .toArray();
      assert.strictEqual(notifsAfterScheduler.length, 1, 'Scheduler cycles must not add duplicate notifications');

      // Ensure no per-booking notification was created for any of the 13 recurring occurrences
      const perOccurrenceNotifs = await dbAny.db
        .collection('admin_notifications')
        .find({ referenceId: { $in: sahilBookings.map((b) => b.id) } })
        .toArray();
      assert.strictEqual(perOccurrenceNotifs.length, 0, 'Scheduler/recurring occurrences must NOT emit individual booking notifications');

      // Update action -> exactly 1 additional consolidated notification
      const updRes = await req(
        server,
        'PUT',
        `/api/admin/recurring-schedules/${encodeURIComponent(sahilScheduleId)}`,
        { resourceId: 'pool-table-2', applyToFutureBookings: true },
        adminHeaders
      );
      assert.strictEqual(updRes.status, 200);
      const notifsAfterUpdate = await dbAny.db
        .collection('admin_notifications')
        .find({ recurringScheduleId: sahilScheduleId })
        .toArray();
      assert.strictEqual(notifsAfterUpdate.length, 2, 'Schedule update must add exactly 1 consolidated notification');
      assert.ok(notifsAfterUpdate.some((n: any) => n.notificationKind === 'recurring_updated' && n.title === 'Recurring Booking Updated'));

      // Cancel 1 occurrence -> exactly 1 additional consolidated notification
      const firstSahilDate = sahilBookings[0].date;
      const occCancelRes = await req(
        server,
        'POST',
        `/api/admin/recurring-schedules/${encodeURIComponent(sahilScheduleId)}/occurrences/${firstSahilDate}/action`,
        { action: 'cancelled' },
        adminHeaders
      );
      assert.strictEqual(occCancelRes.status, 200);
      const notifsAfterOccCancel = await dbAny.db
        .collection('admin_notifications')
        .find({ recurringScheduleId: sahilScheduleId })
        .toArray();
      assert.strictEqual(notifsAfterOccCancel.length, 3, 'Cancelling 1 occurrence must add exactly 1 consolidated notification');

      // Cancel entire schedule -> exactly 1 additional consolidated notification
      const schCancelRes = await req(
        server,
        'PATCH',
        `/api/admin/recurring-schedules/${encodeURIComponent(sahilScheduleId)}/status`,
        { status: 'ended' },
        adminHeaders
      );
      assert.strictEqual(schCancelRes.status, 200);
      const notifsAfterSchCancel = await dbAny.db
        .collection('admin_notifications')
        .find({ recurringScheduleId: sahilScheduleId })
        .toArray();
      assert.strictEqual(notifsAfterSchCancel.length, 4, 'Cancelling full schedule must add exactly 1 consolidated notification');
      assert.ok(notifsAfterSchCancel.some((n: any) => n.notificationKind === 'recurring_cancelled' && n.title === 'Recurring Booking Cancelled'));

      // Normal individual customer booking MUST continue generating its regular notification!
      const regularRes = await req(
        server,
        'POST',
        '/api/bookings',
        {
          customerName: 'Individual Guest',
          phone: '9876500999',
          resourceId: 'ps5-station-2',
          date: d1,
          startTime: '14:00',
          durationMinutes: 60,
          numberOfPeople: 2,
          notes: 'Normal individual booking check',
        }
      );
      assert.strictEqual(regularRes.status, 201, `Expected 201 on normal booking, got ${regularRes.status}`);
      const regularId = regularRes.body.data.id;
      let regularNotif: any = null;
      for (let i = 0; i < 20; i++) {
        regularNotif = await dbAny.db.collection('admin_notifications').findOne({ referenceId: regularId });
        if (regularNotif) break;
        await new Promise((r) => setTimeout(r, 150));
      }
      assert.ok(regularNotif, 'Normal individual customer booking must still generate its standard notification');
      assert.strictEqual(regularNotif.title, 'GioCasa — New Gaming Booking');

      // Test notification read/unread preservation via API
      const listNotifRes = await req(server, 'GET', '/api/admin/notifications?limit=20', undefined, adminHeaders);
      assert.strictEqual(listNotifRes.status, 200);
      assert.ok(listNotifRes.body.data.notifications.length >= 5);
      const markReadRes = await req(
        server,
        'PATCH',
        `/api/admin/notifications/${encodeURIComponent(nCreate.id)}/read`,
        undefined,
        adminHeaders
      );
      assert.strictEqual(markReadRes.status, 200);
      const verifyRead = await dbAny.db.collection('admin_notifications').findOne({ id: nCreate.id });
      assert.strictEqual(verifyRead.isRead, true, 'Notification read/unread toggle must continue working');
    });

    console.log(`\n📊 Regression Results: ${passed} passed, ${failed} failed\n`);
    if (failed > 0) {
      process.exitCode = 1;
    }
  } finally {
    recurringBookingService.stopScheduler();
    if (server) {
      await new Promise<void>((resolve) => server!.close(() => resolve()));
    }
    try {
      if (dbAny.db) {
        await dbAny.db.dropDatabase();
        console.log(`🧹 Dropped isolated test DB: ${TEST_DB_NAME}`);
      }
    } catch (dropErr) {
      console.warn('Warning dropping isolated test DB:', dropErr);
    }
    await dbService.close();
    try {
      fs.rmSync(TEST_DATA_DIR, { recursive: true, force: true });
    } catch {
      // ignore temp dir cleanup warnings
    }
  }
}

runTests().catch((err) => {
  console.error('Fatal regression suite failure:', err);
  process.exit(1);
});
