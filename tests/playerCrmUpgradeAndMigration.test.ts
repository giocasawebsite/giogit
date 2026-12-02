import fs from 'node:fs';
import http from 'node:http';
import express from 'express';
import { MongoClient, ObjectId } from 'mongodb';

// ISOLATION GUARANTEE: Override database name BEFORE importing config / dbService / routes
const ISOLATED_TEST_DB = `giocasa_test_upgrade_${Date.now()}`;
process.env.MONGODB_DB_NAME = ISOLATED_TEST_DB;

let passed = 0;
let failed = 0;

function assert(condition: boolean, label: string) {
  if (condition) {
    passed++;
    console.log(`  ✅ PASS: ${label}`);
  } else {
    failed++;
    console.error(`  ❌ FAIL: ${label}`);
  }
}

async function runTests() {
  const { config } = await import('../server/config');
  const {
    extractFirstNameForId,
    formatSequenceNumber,
    isNewFormatPlayerId,
    playerIdService,
    PLAYER_ID_COUNTER_NAME,
  } = await import('../server/services/playerIdService');
  const {
    createFullDatabaseBackup,
    generateMigrationPreview,
    executePlayerIdMigration,
    verifyPostMigrationDatabase,
  } = await import('../server/scripts/migratePlayerIds');

  console.log('==================================================================');
  console.log('🧪 GIOCASA PLAYER CRM UPGRADE & MIGRATION — ISOLATED TEST SUITE');
  console.log('==================================================================');

  if (config.dbName === 'giocasa' || config.dbName !== ISOLATED_TEST_DB) {
    throw new Error(`ABORTED: Safety check failed — dbName was "${config.dbName}" instead of isolated "${ISOLATED_TEST_DB}"`);
  }
  assert(true, `Running strictly in isolated MongoDB database: ${config.dbName}`);

  if (!config.mongoUri) {
    throw new Error('MONGODB_URI is required to run isolated MongoDB tests.');
  }

  // Dynamic import after env override
  const { dbService } = await import('../server/db');
  const playersRouter = (await import('../server/routes/players')).default;
  const adminPlayersRouter = (await import('../server/routes/adminPlayers')).default;
  const adminRouter = (await import('../server/routes/admin')).default;
  const tournamentsRouter = (await import('../server/routes/tournaments')).default;

  const client = new MongoClient(config.mongoUri);
  await client.connect();
  const rawDb = client.db(ISOLATED_TEST_DB);

  let server: http.Server | null = null;
  let backupDirToClean: string | null = null;

  try {
    // -----------------------------------------------------------------------
    // SECTION 1: Name Extraction, Formatting & Sequence Boundaries
    // -----------------------------------------------------------------------
    console.log('\n[1] Name Extraction, Capitalization & Sequence Formatting');
    const r1 = extractFirstNameForId('Sahil Mishra');
    assert(r1.valid && r1.firstName === 'Sahil', `Extracts exact capitalization: "Sahil Mishra" -> "${r1.firstName}"`);

    const r2 = extractFirstNameForId('aman gupta');
    assert(r2.valid && r2.firstName === 'aman', `Preserves lowercase first name: "aman gupta" -> "${r2.firstName}"`);

    const r3 = extractFirstNameForId('McDonald Ray');
    assert(r3.valid && r3.firstName === 'McDonald', `Preserves camel/Mc case: "McDonald Ray" -> "${r3.firstName}"`);

    const r4 = extractFirstNameForId('José Silva');
    assert(r4.valid && r4.firstName === 'Jose', `Strips diacritics cleanly: "José Silva" -> "${r4.firstName}"`);

    assert(!extractFirstNameForId('').valid, 'Rejects empty name before incrementing sequence');
    assert(!extractFirstNameForId('12345').valid, 'Rejects numeric name before incrementing sequence');
    assert(!extractFirstNameForId('!!!').valid, 'Rejects symbol-only name before incrementing sequence');

    assert(formatSequenceNumber(1) === '001', '1 -> 001');
    assert(formatSequenceNumber(9) === '009', '9 -> 009');
    assert(formatSequenceNumber(10) === '010', '10 -> 010');
    assert(formatSequenceNumber(99) === '099', '99 -> 099');
    assert(formatSequenceNumber(100) === '100', '100 -> 100');
    assert(formatSequenceNumber(101) === '101', '101 -> 101');
    assert(formatSequenceNumber(1000) === '1000', '1000 -> 1000');

    // Boundary progression check using isolated DB counter
    await rawDb.collection('counters').updateOne(
      { _id: PLAYER_ID_COUNTER_NAME as any },
      { $set: { seq: 8, prefix: 'GC-' } },
      { upsert: true }
    );
    const s9 = await playerIdService.generateNextPlayerId(rawDb, 'Aman');
    const s10 = await playerIdService.generateNextPlayerId(rawDb, 'Karan');
    assert(s9.gioId === 'GC-Aman009' && s10.gioId === 'GC-Karan010', `008->009->010 boundary: ${s9.gioId}, ${s10.gioId}`);

    await rawDb.collection('counters').updateOne({ _id: PLAYER_ID_COUNTER_NAME as any }, { $set: { seq: 98 } });
    const s99 = await playerIdService.generateNextPlayerId(rawDb, 'Neha');
    const s100 = await playerIdService.generateNextPlayerId(rawDb, 'Arjun');
    const s101 = await playerIdService.generateNextPlayerId(rawDb, 'Mohit');
    assert(
      s99.gioId === 'GC-Neha099' && s100.gioId === 'GC-Arjun100' && s101.gioId === 'GC-Mohit101',
      `099->100->101 boundary: ${s99.gioId}, ${s100.gioId}, ${s101.gioId}`
    );

    await rawDb.collection('counters').updateOne({ _id: PLAYER_ID_COUNTER_NAME as any }, { $set: { seq: 999 } });
    const s1000 = await playerIdService.generateNextPlayerId(rawDb, 'Rahul');
    assert(s1000.gioId === 'GC-Rahul1000', `999->1000 boundary: ${s1000.gioId}`);

    // Clean counter before migration tests
    await rawDb.collection('counters').deleteMany({});

    // -----------------------------------------------------------------------
    // SECTION 2: Safe Migration Preview, Backup, Execution, Cascades & Idempotency
    // -----------------------------------------------------------------------
    console.log('\n[2] Safe Migration, Backup, Preview, Cascades & Idempotency');
    const oid1 = new ObjectId();
    const oid2 = new ObjectId();
    const oid3 = new ObjectId();
    const oidBad = new ObjectId();

    await rawDb.collection('players').insertMany([
      {
        _id: oid1,
        id: 'ply-1',
        gioId: 'GIO-AAA111',
        referralCode: 'REF-111',
        name: 'Sahil Mishra',
        gamerTag: 'SahilPro',
        phone: '9876543210',
        normalizedPhone: '9876543210',
        email: 'sahil@example.com',
        membershipTier: 'vip',
        status: 'active',
        identityVerificationStatus: 'verified',
        notes: [{ id: 'n1', text: 'Linked legacy GIO-AAA111', author: 'Admin', createdAt: '2026-01-01T00:00:00Z' }],
        reminders: [],
        tags: ['VIP'],
        consent: { whatsappUpdates: true, emailUpdates: true },
        loyalty: { pointsBalance: 500, lifetimePoints: 500, tier: 'vip' },
        stats: { tournamentCount: 1, tournamentWins: 0, bookingsCount: 2, completedBookingsCount: 2, totalHoursPlayed: 4, totalSpend: 1200 },
        referralCount: 1,
        successfulReferralCount: 1,
        createdAt: '2026-01-01T09:00:00.000Z',
        updatedAt: '2026-01-01T09:00:00.000Z',
      },
      {
        _id: oid2,
        id: 'ply-2',
        gioId: 'GIO-BBB222',
        referralCode: 'REF-222',
        referredBy: 'GIO-AAA111',
        name: 'Rahul Sharma',
        gamerTag: 'Rahul_S',
        phone: '9876500001',
        normalizedPhone: '9876500001',
        membershipTier: 'standard',
        status: 'active',
        identityVerificationStatus: 'verified',
        notes: [],
        reminders: [],
        tags: [],
        consent: { whatsappUpdates: true, emailUpdates: true },
        loyalty: { pointsBalance: 50, lifetimePoints: 50, tier: 'standard' },
        stats: { tournamentCount: 0, tournamentWins: 0, bookingsCount: 1, completedBookingsCount: 1, totalHoursPlayed: 1, totalSpend: 250 },
        referralCount: 0,
        successfulReferralCount: 0,
        createdAt: '2026-01-02T09:00:00.000Z',
        updatedAt: '2026-01-02T09:00:00.000Z',
      },
      {
        _id: oid3,
        id: 'ply-3',
        gioId: 'GIO-CCC333',
        referralCode: 'REF-333',
        name: 'Rahul Verma',
        gamerTag: 'Rahul_V',
        phone: '9876500002',
        normalizedPhone: '9876500002',
        membershipTier: 'standard',
        status: 'active',
        identityVerificationStatus: 'verified',
        notes: [],
        reminders: [],
        tags: [],
        consent: { whatsappUpdates: true, emailUpdates: true },
        loyalty: { pointsBalance: 0, lifetimePoints: 0, tier: 'standard' },
        stats: { tournamentCount: 0, tournamentWins: 0, bookingsCount: 0, completedBookingsCount: 0, totalHoursPlayed: 0, totalSpend: 0 },
        referralCount: 0,
        successfulReferralCount: 0,
        createdAt: '2026-01-03T09:00:00.000Z',
        updatedAt: '2026-01-03T09:00:00.000Z',
      },
      {
        _id: oidBad,
        id: 'ply-bad',
        gioId: 'GIO-BAD999',
        referralCode: 'REF-BAD',
        name: '1234',
        gamerTag: 'BadUser',
        phone: '9876599999',
        normalizedPhone: '9876599999',
        membershipTier: 'standard',
        status: 'active',
        identityVerificationStatus: 'unverified',
        notes: [],
        reminders: [],
        tags: [],
        consent: { whatsappUpdates: true, emailUpdates: true },
        loyalty: { pointsBalance: 0, lifetimePoints: 0, tier: 'standard' },
        stats: { tournamentCount: 0, tournamentWins: 0, bookingsCount: 0, completedBookingsCount: 0, totalHoursPlayed: 0, totalSpend: 0 },
        referralCount: 0,
        successfulReferralCount: 0,
        createdAt: '2026-01-04T09:00:00.000Z',
        updatedAt: '2026-01-04T09:00:00.000Z',
      },
    ]);

    // Related collections pointing to ply-1 / GIO-AAA111
    await rawDb.collection('bookings').insertOne({
      id: 'GC-BOOK01',
      customerName: 'Sahil Mishra',
      phone: '9876543210',
      playerId: 'ply-1',
      resourceId: 'ps5-1',
      resourceName: 'PS5 Station 1',
      category: 'ps5',
      date: '2026-01-10',
      startTime: '14:00',
      endTime: '16:00',
      durationMinutes: 120,
      numberOfPeople: 1,
      totalAmount: 400,
      status: 'completed',
      paymentStatus: 'paid',
      notes: 'Player: @SahilPro (ID: GIO-AAA111)',
      createdAt: '2026-01-10T08:00:00Z',
      updatedAt: '2026-01-10T10:00:00Z',
    });

    await rawDb.collection('loyalty_ledger').insertOne({
      id: 'ledg-1',
      playerId: 'ply-1',
      gioId: 'GIO-AAA111',
      points: 40,
      type: 'earn',
      reason: 'Completed booking GC-BOOK01',
      createdAt: '2026-01-10T10:00:00Z',
    });

    await rawDb.collection('referrals').insertOne({
      id: 'ref-1',
      referrerPlayerId: 'ply-1',
      referrerGioId: 'GIO-AAA111',
      referrerName: 'Sahil Mishra',
      referredPlayerId: 'ply-2',
      referredGioId: 'GIO-BBB222',
      referredName: 'Rahul Sharma',
      referralCode: 'REF-111',
      status: 'completed',
      createdAt: '2026-01-02T09:00:00Z',
      updatedAt: '2026-01-02T09:00:00Z',
    });

    await rawDb.collection('automation_events').insertOne({
      id: 'evt-1',
      eventType: 'player.registered',
      entityId: 'ply-1',
      entityType: 'player',
      payload: { gioId: 'GIO-AAA111', name: 'Sahil Mishra' },
      status: 'pending',
      createdAt: '2026-01-01T09:00:00Z',
    });

    const previewInvalid = await generateMigrationPreview(rawDb);
    assert(previewInvalid.flaggedCount === 1 && !previewInvalid.canSafelyExecute, 'Preview cleanly flags numeric name without mutating DB');

    // Remove invalid test record and run full backup + migration + verify
    await rawDb.collection('players').deleteOne({ _id: oidBad });

    const backupInfo = await createFullDatabaseBackup(rawDb);
    backupDirToClean = backupInfo.backupDir;
    assert(fs.existsSync(backupInfo.backupDir) && backupInfo.totalDocuments >= 7, 'Full disk + Mongo backup snapshot created before migration');

    const migRun1 = await executePlayerIdMigration(rawDb, client, backupInfo.backupDir);
    if (migRun1.backupInfo?.backupDir && migRun1.backupInfo.backupDir !== backupDirToClean) {
      fs.rmSync(migRun1.backupInfo.backupDir, { recursive: true, force: true });
    }
    assert(migRun1.success && migRun1.migratedCount === 3 && migRun1.finalCounterValue === 3, `Migration run 1 succeeded: count=${migRun1.migratedCount}, counter=${migRun1.finalCounterValue}`);

    const migPlayer1 = await rawDb.collection('players').findOne({ _id: oid1 });
    const migPlayer2 = await rawDb.collection('players').findOne({ _id: oid2 });
    const migPlayer3 = await rawDb.collection('players').findOne({ _id: oid3 });
    assert(
      migPlayer1?.gioId === 'GC-Sahil001' &&
      migPlayer2?.gioId === 'GC-Rahul002' &&
      migPlayer3?.gioId === 'GC-Rahul003',
      `Deterministic chronological IDs assigned: ${migPlayer1?.gioId}, ${migPlayer2?.gioId}, ${migPlayer3?.gioId}`
    );
    assert(migPlayer1?.loyalty?.pointsBalance === 500 && migPlayer1?.stats?.totalSpend === 1200, 'Loyalty balance and lifetime stats preserved unchanged');
    assert(migPlayer2?.referredBy === 'GC-Sahil001', `Player referredBy cascaded cleanly: ${migPlayer2?.referredBy}`);

    const migBooking1 = await rawDb.collection('bookings').findOne({ id: 'GC-BOOK01' });
    const migLedger1 = await rawDb.collection('loyalty_ledger').findOne({ id: 'ledg-1' });
    const migRef1 = await rawDb.collection('referrals').findOne({ id: 'ref-1' });
    const migEvt1 = await rawDb.collection('automation_events').findOne({ id: 'evt-1' });
    assert(
      migBooking1?.gioId === 'GC-Sahil001' &&
      migBooking1?.playerMongoId === String(oid1) &&
      migBooking1?.notes?.includes('GC-Sahil001') &&
      !migBooking1?.notes?.includes('GIO-AAA111'),
      `Booking notes and references updated without touching booking.id (${migBooking1?.id})`
    );
    assert(migLedger1?.gioId === 'GC-Sahil001', 'Loyalty ledger updated to new gioId');
    assert(migRef1?.referrerGioId === 'GC-Sahil001' && migRef1?.referredGioId === 'GC-Rahul002', 'Referrals updated to new gioIds');
    assert(migEvt1?.payload?.gioId === 'GC-Sahil001', 'Automation events payload updated to new gioId');

    const ver1 = await verifyPostMigrationDatabase(rawDb);
    assert(ver1.passed && ver1.staleOldIdsInRelatedCollections.length === 0 && ver1.staleOldIdsInPlayers.length === 0, 'Post-migration verifier reports 0 stale old references');

    // Run 2: Verify Idempotency
    const migRun2 = await executePlayerIdMigration(rawDb, client, backupInfo.backupDir);
    if (migRun2.backupInfo?.backupDir && migRun2.backupInfo.backupDir !== backupDirToClean) {
      fs.rmSync(migRun2.backupInfo.backupDir, { recursive: true, force: true });
    }
    assert(
      migRun2.success &&
      migRun2.migratedCount === 0 &&
      migRun2.alreadyMigratedCount === 3 &&
      migRun2.finalCounterValue === 3,
      `Second migration run is 100% idempotent (newly migrated=${migRun2.migratedCount}, counter=${migRun2.finalCounterValue})`
    );

    // -----------------------------------------------------------------------
    // SECTION 3: Initialize dbService & Spin Up Local Express Server
    // -----------------------------------------------------------------------
    console.log('\n[3] Initializing dbService & Ephemeral Express API Server');
    await dbService.init();

    // Seed an open tournament in isolated DB for registration test
    const tourneyDateFuture = new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10);
    await dbService.createTournament({
      title: 'Test Arena Cup',
      slug: 'test-arena-cup',
      gameTitle: 'EA Sports FC 25',
      category: 'ps5',
      format: '1v1',
      status: 'published',
      registrationOpeningDate: '2020-01-01',
      registrationOpeningTime: '00:00',
      registrationDeadlineDate: tourneyDateFuture,
      registrationDeadlineTime: '23:59',
      startDate: tourneyDateFuture,
      startTime: '18:00',
      maxCapacity: 32,
      entryFeePaise: 0,
      venue: 'GioCasa Arena',
      rules: ['Respect players'],
      isRegistrationApprovalRequired: false,
      waitlistEnabled: false,
      waitlistCapacity: 0,
    });

    const app = express();
    app.use(express.json());
    app.use('/api/players', playersRouter);
    app.use('/api/admin/players', adminPlayersRouter);
    app.use('/api/admin', adminRouter);
    app.use('/api/tournaments', tournamentsRouter);

    await new Promise<void>((resolve) => {
      server = app.listen(0, '127.0.0.1', () => resolve());
    });
    const addr = server.address() as any;
    const baseUrl = `http://127.0.0.1:${addr.port}/api`;
    const adminHeaders = {
      'Content-Type': 'application/json',
      'x-admin-passcode': config.adminPasscode,
    };

    // -----------------------------------------------------------------------
    // SECTION 4: Global Continuation (N + 1) + All Creation Flows + Concurrency
    // -----------------------------------------------------------------------
    console.log('\n[4] Global Sequence Continuation & Concurrent Registrations');

    // Website registration should continue at N+1 = 004 and ignore attempted custom GIO ID
    const webRegRes = await fetch(`${baseUrl}/players/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Vikram Singh',
        phone: '9876500004',
        customGioId: 'GIOCUSTOM99',
        email: 'vikram@example.com',
      }),
    }).then((r) => r.json());
    assert(
      webRegRes.success && webRegRes.data?.player?.gioId === 'GC-Vikram004',
      `Website registration gets sequential N+1 ID & ignores legacy custom ID: ${webRegRes.data?.player?.gioId}`
    );

    // Admin CRM creation should get 005
    const adminCreateRes = await fetch(`${baseUrl}/admin/players`, {
      method: 'POST',
      headers: adminHeaders,
      body: JSON.stringify({
        name: 'Ananya Rao',
        phone: '9876500005',
        whatsappNumber: '9876509995',
      }),
    }).then((r) => r.json());
    assert(
      adminCreateRes.success && adminCreateRes.data?.gioId === 'GC-Ananya005',
      `Admin CRM player creation gets next sequential ID: ${adminCreateRes.data?.gioId}`
    );

    // Deleting a player does NOT reuse deleted sequence numbers (Next is 006)
    await rawDb.collection('players').deleteOne({ id: adminCreateRes.data.id });
    const afterDeleteRes = await fetch(`${baseUrl}/players/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Kabir Mehta', phone: '9876500006' }),
    }).then((r) => r.json());
    assert(afterDeleteRes.data?.player?.gioId === 'GC-Kabir006', `Deleted seq number NOT reused -> got ${afterDeleteRes.data?.player?.gioId}`);

    // 5 concurrent identical phone registrations -> must NOT create duplicates or waste sequences
    const dupConRes = await Promise.all(
      Array.from({ length: 5 }, () =>
        fetch(`${baseUrl}/players/register`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ name: 'Devika Nair', phone: '9876500007' }),
        }).then((r) => r.json())
      )
    );
    const devikaIds = new Set(dupConRes.map((r) => r.data?.player?.gioId));
    assert(
      devikaIds.size === 1 && devikaIds.has('GC-Devika007'),
      `5 simultaneous duplicate-phone requests converge to single profile (${Array.from(devikaIds).join(', ')})`
    );

    // 20 simultaneous distinct player creations via /admin/players -> strictly unique & contiguous 008..027
    const concUsers = Array.from({ length: 20 }, (_, i) => ({
      name: `Player${String.fromCharCode(65 + (i % 26))} Last`,
      phone: `9811100${String(i + 10).padStart(3, '0')}`,
    }));
    const concResponses = await Promise.all(
      concUsers.map((u) =>
        fetch(`${baseUrl}/admin/players`, {
          method: 'POST',
          headers: adminHeaders,
          body: JSON.stringify(u),
        }).then((r) => r.json())
      )
    );
    const concGioIds = concResponses.map((r) => r.data?.gioId).filter(Boolean);
    const uniqueConcIds = new Set(concGioIds);
    assert(
      uniqueConcIds.size === 20 && concGioIds.every((id) => isNewFormatPlayerId(id)),
      `20 parallel registrations produced ${uniqueConcIds.size} unique valid GC- IDs`
    );

    // -----------------------------------------------------------------------
    // SECTION 5: Admin Autocomplete Search & Disambiguation
    // -----------------------------------------------------------------------
    console.log('\n[5] Admin Player Search & Autocomplete');

    const searchPartial = await fetch(`${baseUrl}/admin/players/search?q=Sah`, { headers: adminHeaders }).then((r) => r.json());
    assert(
      searchPartial.success && searchPartial.data.some((s: any) => s.gioId === 'GC-Sahil001'),
      `Partial name "Sah" matches "Sahil Mishra" (GC-Sahil001)`
    );

    const searchInitials = await fetch(`${baseUrl}/admin/players/search?q=SM`, { headers: adminHeaders }).then((r) => r.json());
    assert(
      searchInitials.success && searchInitials.data.some((s: any) => s.gioId === 'GC-Sahil001'),
      `Initials "SM" matches "Sahil Mishra" (GC-Sahil001)`
    );

    const searchDuplicateNames = await fetch(`${baseUrl}/admin/players/search?q=Rahul`, { headers: adminHeaders }).then((r) => r.json());
    assert(
      searchDuplicateNames.success &&
      searchDuplicateNames.data.some((s: any) => s.gioId === 'GC-Rahul002' && s.phone === '9876500001') &&
      searchDuplicateNames.data.some((s: any) => s.gioId === 'GC-Rahul003' && s.phone === '9876500002'),
      'Duplicate player names "Rahul" are cleanly disambiguated with distinct Player ID & phone'
    );

    const searchNone = await fetch(`${baseUrl}/admin/players/search?q=ZZZZUNMATCHED99`, { headers: adminHeaders }).then((r) => r.json());
    assert(searchNone.success && Array.isArray(searchNone.data) && searchNone.data.length === 0, 'Unmatched query returns empty suggestions');

    // -----------------------------------------------------------------------
    // SECTION 6: Manual Booking Linking, Booking-Only Override vs CRM Update, & Tournament Flow
    // -----------------------------------------------------------------------
    console.log('\n[6] Manual Booking Auto-Fill Linking & Tournament Flow');

    // 6a. Manual booking selecting existing GC-Sahil001, overriding phone ONLY for this booking
    const manualBookingOnly = await fetch(`${baseUrl}/admin/bookings`, {
      method: 'POST',
      headers: adminHeaders,
      body: JSON.stringify({
        customerName: 'Sahil Mishra',
        phone: '9999911111', // booking-only alternate number
        resourceId: 'ps5-station-1',
        date: tourneyDateFuture,
        startTime: '12:00',
        endTime: '13:00',
        selectedPlayerId: 'ply-1',
        selectedPlayerMongoId: String(oid1),
        selectedPlayerGioId: 'GC-Sahil001',
        updatePermanentProfile: false,
      }),
    }).then((r) => r.json());

    const sahilAfterBookingOnly = await dbService.getPlayerById('ply-1');
    const totalPlayersBeforeNew = await rawDb.collection('players').countDocuments({});
    assert(
      manualBookingOnly.success &&
      manualBookingOnly.data?.playerId === 'ply-1' &&
      manualBookingOnly.data?.playerMongoId === String(oid1) &&
      manualBookingOnly.data?.gioId === 'GC-Sahil001' &&
      sahilAfterBookingOnly?.phone === '9876543210',
      `Manual booking links _id & GC-Sahil001 without overwriting permanent CRM phone (still ${sahilAfterBookingOnly?.phone})`
    );

    // 6b. Manual booking updating CRM profile explicitly
    const manualUpdateCrm = await fetch(`${baseUrl}/admin/bookings`, {
      method: 'POST',
      headers: adminHeaders,
      body: JSON.stringify({
        customerName: 'Rahul Sharma',
        phone: '9876500001',
        whatsappNumber: '9876588888',
        resourceId: 'ps5-station-1',
        date: tourneyDateFuture,
        startTime: '14:00',
        endTime: '15:00',
        selectedPlayerId: 'ply-2',
        selectedPlayerMongoId: String(oid2),
        selectedPlayerGioId: 'GC-Rahul002',
        updatePermanentProfile: true,
      }),
    }).then((r) => r.json());
    const rahulAfterUpdate = await dbService.getPlayerById('ply-2');
    const totalPlayersAfterExisting = await rawDb.collection('players').countDocuments({});
    assert(
      manualUpdateCrm.success &&
      rahulAfterUpdate?.whatsappNumber === '9876588888' &&
      totalPlayersAfterExisting === totalPlayersBeforeNew,
      `Manual booking with updatePermanentProfile=true updates WhatsApp (${rahulAfterUpdate?.whatsappNumber}) & creates NO duplicate profile`
    );

    // 6c. Manual booking with NEW walk-in customer creates centralized sequential GC- ID
    const manualWalkIn = await fetch(`${baseUrl}/admin/bookings`, {
      method: 'POST',
      headers: adminHeaders,
      body: JSON.stringify({
        customerName: 'Zoya Khan',
        phone: '9822200028',
        resourceId: 'ps5-station-1',
        date: tourneyDateFuture,
        startTime: '16:00',
        endTime: '17:00',
      }),
    }).then((r) => r.json());
    assert(
      manualWalkIn.success && manualWalkIn.data?.gioId === 'GC-Zoya028',
      `New walk-in manual booking creates & links sequential player ID: ${manualWalkIn.data?.gioId}`
    );

    // 6d. Tournament registration uses SAME global sequence -> 029
    const tourneyReg = await fetch(`${baseUrl}/tournaments/test-arena-cup/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        participantName: 'Rohan Das',
        phone: '9833300029',
        inGameId: 'RohanGG',
        rulesAccepted: true,
      }),
    }).then((r) => r.json());
    assert(
      tourneyReg.success && tourneyReg.data?.registration?.gioId === 'GC-Rohan029',
      `Tournament registration uses same global sequential ID: ${tourneyReg.data?.registration?.gioId}`
    );

    // -----------------------------------------------------------------------
    // SECTION 7: Case-Insensitive Active Lookup & Restricted Old-ID Migration Lookup
    // -----------------------------------------------------------------------
    console.log('\n[7] Active Case-Insensitive Lookup & Restricted Admin Migration Lookup');

    const activeLowerLookup = await fetch(`${baseUrl}/players/lookup`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ gioId: 'gc-sahil001' }),
    }).then((r) => r.json());
    assert(
      activeLowerLookup.success && activeLowerLookup.data?.player?.gioId === 'GC-Sahil001',
      `Public case-insensitive lookup resolves "gc-sahil001" -> "${activeLowerLookup.data?.player?.gioId}"`
    );

    const publicOldIdRejected = await fetch(`${baseUrl}/players/lookup`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ gioId: 'GIO-AAA111' }),
    }).then((r) => r.json());
    assert(!publicOldIdRejected.success, 'Old pre-migration ID (GIO-AAA111) is NOT active in public lookup');

    const adminOldLookup = await fetch(`${baseUrl}/admin/players/migration-lookup?oldId=GIO-AAA111`, {
      headers: adminHeaders,
    }).then((r) => r.json());
    assert(
      adminOldLookup.success &&
      adminOldLookup.data?.oldGioId === 'GIO-AAA111' &&
      adminOldLookup.data?.currentGioId === 'GC-Sahil001',
      `Restricted admin migration lookup resolves GIO-AAA111 -> ${adminOldLookup.data?.currentGioId}`
    );
  } finally {
    if (server) {
      await new Promise<void>((resolve) => server!.close(() => resolve()));
    }
    await dbService.close();
    console.log(`\n🧹 Dropping isolated test database "${ISOLATED_TEST_DB}"...`);
    await rawDb.dropDatabase();
    await client.close();
    if (backupDirToClean && fs.existsSync(backupDirToClean)) {
      fs.rmSync(backupDirToClean, { recursive: true, force: true });
      console.log(`🧹 Cleaned up temporary test backup folder.`);
    }
  }

  console.log('\n==================================================================');
  console.log(`TEST SUMMARY: ${passed} passed, ${failed} failed (Total: ${passed + failed})`);
  console.log('==================================================================');

  if (failed > 0) {
    process.exit(1);
  }
}

runTests().catch((err) => {
  console.error('❌ Test suite crashed:', err);
  process.exit(1);
});
