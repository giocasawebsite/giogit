/**
 * GioCasa Player ID Backup, Preview, Migration & Verification Script
 *
 * Usage:
 *   npx tsx server/scripts/migratePlayerIds.ts --backup
 *   npx tsx server/scripts/migratePlayerIds.ts --preview
 *   npx tsx server/scripts/migratePlayerIds.ts --execute
 *   npx tsx server/scripts/migratePlayerIds.ts --verify
 *
 * Features:
 * - Complete MongoDB backup (disk JSON under server/backups/ + MongoDB snapshot collection)
 * - Deterministic ordering by createdAt ASC, _id ASC
 * - Strict validation of first names, duplicate IDs, and unresolved references
 * - Idempotent: running --execute twice never regenerates or renumbers already-migrated IDs
 * - Tracks every player in `player_id_migrations` collection with oldGioId -> newGioId audit trail
 * - Updates every denormalized Player ID reference across all related collections
 * - Sets atomic global counter (`counters._id = 'player_id_seq'`) to final max sequence
 */

import fs from 'node:fs';
import path from 'node:path';
import { MongoClient, Db, ObjectId } from 'mongodb';
import { config } from '../config';
import {
  PLAYER_ID_COUNTER_NAME,
  extractFirstNameForId,
  formatPlayerId,
  isNewFormatPlayerId,
  normalizeGioId,
  parsePlayerIdSequence,
  playerIdService,
} from '../services/playerIdService';
import { Player } from '../types';

export interface MigrationAuditRecord {
  playerId: string;
  mongoObjectId: string;
  playerName: string;
  extractedFirstName: string;
  oldGioId: string;
  newGioId: string;
  normalizedNewGioId: string;
  sequenceNumber: number;
  status: 'in_progress' | 'completed';
  migratedAt: string;
  updatedAt: string;
  relatedCounts?: Record<string, number>;
}

export interface MigrationPreviewItem {
  sequenceNumber: number;
  mongoObjectId: string;
  playerId: string;
  playerName: string;
  phone: string;
  status: string;
  createdAt: string;
  oldGioId: string;
  extractedFirstName: string;
  proposedNewGioId: string;
  alreadyMigrated: boolean;
  valid: boolean;
  error?: string;
  relatedRecords: {
    bookingsByPlayerId: number;
    bookingsNotesRefs: number;
    eventReservations: number;
    diningReservations: number;
    tournamentRegistrations: number;
    loyaltyLedger: number;
    referrals: number;
    crmReminders: number;
    communicationLogs: number;
    automationEvents: number;
    adminNotificationsRefs: number;
  };
}

export interface MigrationPreviewReport {
  timestamp: string;
  totalPlayers: number;
  eligibleToMigrate: number;
  alreadyMigratedCount: number;
  flaggedCount: number;
  flaggedRecords: Array<{
    mongoObjectId: string;
    playerId: string;
    playerName: string;
    oldGioId: string;
    reason: string;
  }>;
  unresolvedReferences: Array<{
    collection: string;
    docId: string;
    field: string;
    value: string;
    note: string;
  }>;
  proposedUniqueCheckPassed: boolean;
  duplicateProposedIds: string[];
  finalSequenceCounterValue: number;
  previewItems: MigrationPreviewItem[];
}

const AUDIT_COLLECTION = 'player_id_migrations';

function escapeRegex(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function replaceOldIdTokens(text: string, oldToNewMap: Map<string, string>): { changed: boolean; updated: string; hits: number } {
  if (!text || typeof text !== 'string') return { changed: false, updated: text, hits: 0 };
  let updated = text;
  let hits = 0;

  // Sort longest old IDs first to avoid partial overlap
  const sortedOldIds = Array.from(oldToNewMap.keys()).sort((a, b) => b.length - a.length);
  for (const oldId of sortedOldIds) {
    const newId = oldToNewMap.get(oldId)!;
    if (!oldId || oldId === newId) continue;
    const regex = new RegExp(`(?<![A-Za-z0-9-])${escapeRegex(oldId)}(?![A-Za-z0-9-])`, 'g');
    if (regex.test(updated)) {
      const matches = updated.match(regex);
      hits += matches ? matches.length : 1;
      updated = updated.replace(regex, newId);
    }
  }

  return { changed: updated !== text, updated, hits };
}

export async function createFullDatabaseBackup(
  db: Db,
  backupRootDir: string = path.join(process.cwd(), 'server', 'backups')
): Promise<{
  backupDir: string;
  mongoSnapshotCollection: string;
  timestamp: string;
  collectionsCount: number;
  totalDocuments: number;
  manifest: Record<string, number>;
}> {
  const ts = new Date().toISOString().replace(/[:.]/g, '-');
  const backupDir = path.join(backupRootDir, `backup_${ts}`);
  fs.mkdirSync(backupDir, { recursive: true });

  const cols = await db.listCollections().toArray();
  const manifest: Record<string, number> = {};
  let totalDocuments = 0;
  let collectionsCount = 0;

  const mongoSnapshotCollection = `backup_snapshot_${ts.replace(/-/g, '_')}`;
  const snapshotDocs: any[] = [];

  for (const c of cols.sort((a, b) => a.name.localeCompare(b.name))) {
    // Skip prior backup snapshot collections to avoid recursive bloat
    if (c.name.startsWith('backup_snapshot_')) continue;

    const docs = await db.collection(c.name).find({}).toArray();
    manifest[c.name] = docs.length;
    totalDocuments += docs.length;
    collectionsCount++;

    fs.writeFileSync(path.join(backupDir, `${c.name}.json`), JSON.stringify(docs, null, 2), 'utf-8');
    snapshotDocs.push({
      collection: c.name,
      count: docs.length,
      createdAt: new Date().toISOString(),
      documents: docs,
    });
  }

  // Write manifest file
  fs.writeFileSync(
    path.join(backupDir, '_backup_manifest.json'),
    JSON.stringify({ timestamp: ts, dbName: db.databaseName, collectionsCount, totalDocuments, manifest }, null, 2),
    'utf-8'
  );

  // Also store a lightweight backup copy of critical identity collections inside MongoDB
  // (respecting 16MB BSON limit per document by saving one document per collection or chunking)
  for (const entry of snapshotDocs) {
    try {
      const serialized = JSON.stringify(entry);
      if (Buffer.byteLength(serialized, 'utf-8') < 12 * 1024 * 1024) {
        await db.collection(mongoSnapshotCollection).insertOne({
          _id: entry.collection as any,
          ...entry,
        });
      }
    } catch (err: any) {
      console.warn(`Warning: Mongo snapshot for ${entry.collection} skipped (${err.message}); disk backup still complete.`);
    }
  }

  return {
    backupDir,
    mongoSnapshotCollection,
    timestamp: ts,
    collectionsCount,
    totalDocuments,
    manifest,
  };
}

export async function generateMigrationPreview(db: Db): Promise<MigrationPreviewReport> {
  const playersCol = db.collection<Player>('players');
  const allPlayers = await playersCol.find({}).toArray();

  // Deterministic order: createdAt ASC, MongoDB _id ASC
  const sortedPlayers = [...allPlayers].sort((a: any, b: any) => {
    const ca = a.createdAt || '';
    const cb = b.createdAt || '';
    if (ca !== cb) return ca.localeCompare(cb);
    return String(a._id).localeCompare(String(b._id));
  });

  // Load existing migration audit log (for idempotency)
  const existingMigrations = await db.collection<MigrationAuditRecord>(AUDIT_COLLECTION).find({}).toArray();
  const auditByPlayerId = new Map<string, MigrationAuditRecord>();
  const auditByMongoId = new Map<string, MigrationAuditRecord>();
  for (const m of existingMigrations) {
    auditByPlayerId.set(m.playerId, m);
    auditByMongoId.set(m.mongoObjectId, m);
  }

  // Track used sequence numbers (so already-migrated players preserve their exact seq & number is never reused)
  const existingSeqNumbers = new Set<number>();
  let maxSeqAssigned = 0;

  // First pass over already migrated records / valid new-format players
  const counterSeq = await playerIdService.getCurrentSequenceNumber(db);
  for (const p of sortedPlayers as any[]) {
    const audit = auditByPlayerId.get(p.id) || auditByMongoId.get(String(p._id));
    if (audit && audit.status === 'completed' && isNewFormatPlayerId(p.gioId)) {
      existingSeqNumbers.add(audit.sequenceNumber);
      maxSeqAssigned = Math.max(maxSeqAssigned, audit.sequenceNumber);
    } else if (isNewFormatPlayerId(p.gioId)) {
      const parsed = parsePlayerIdSequence(p.gioId);
      if (parsed) {
        existingSeqNumbers.add(parsed);
        maxSeqAssigned = Math.max(maxSeqAssigned, parsed);
      }
    }
  }

  // Only advance above counter if already migrated or counter was bumped; for fresh migration, counter starts at 0 -> nextSeq = 1!
  let nextAvailableSeq = Math.max(maxSeqAssigned, existingMigrations.length > 0 ? counterSeq : 0);

  // Gather related collections once in memory for fast preview inspection
  const bookings = await db.collection('bookings').find({}).toArray();
  const events = await db.collection('event_reservations').find({}).toArray();
  const dining = await db.collection('dining_reservations').find({}).toArray();
  const regs = await db.collection('tournament_registrations').find({}).toArray();
  const ledger = await db.collection('loyalty_ledger').find({}).toArray();
  const referrals = await db.collection('referrals').find({}).toArray();
  const reminders = await db.collection('crm_reminders').find({}).toArray();
  const comms = await db.collection('communication_logs').find({}).toArray();
  const autoEvents = await db.collection('automation_events').find({}).toArray();
  const notifications = await db.collection('admin_notifications').find({}).toArray();

  const playerIdSet = new Set(sortedPlayers.map((p) => p.id));
  const playerGioSet = new Set(sortedPlayers.map((p) => p.gioId).filter(Boolean));
  const oldGioCounts = new Map<string, number>();
  for (const p of sortedPlayers) {
    if (p.gioId) oldGioCounts.set(p.gioId, (oldGioCounts.get(p.gioId) || 0) + 1);
  }

  const unresolvedReferences: MigrationPreviewReport['unresolvedReferences'] = [];
  const checkUnresolved = (docs: any[], col: string, fields: string[]) => {
    for (const d of docs) {
      for (const f of fields) {
        if (f === 'playerId' && d[f] && !playerIdSet.has(d[f])) {
          unresolvedReferences.push({
            collection: col,
            docId: String(d.id || d._id),
            field: f,
            value: String(d[f]),
            note: 'References unknown playerId not in players collection',
          });
        }
        if ((f === 'gioId' || f === 'referrerGioId' || f === 'referredGioId') && d[f]) {
          const val = String(d[f]);
          if (!playerGioSet.has(val) && !existingMigrations.some((m) => m.oldGioId === val || m.newGioId === val)) {
            unresolvedReferences.push({
              collection: col,
              docId: String(d.id || d._id),
              field: f,
              value: val,
              note: 'References unknown gioId not matching current or migrated players',
            });
          }
        }
      }
    }
  };

  checkUnresolved(bookings, 'bookings', ['playerId', 'gioId']);
  checkUnresolved(events, 'event_reservations', ['playerId', 'gioId']);
  checkUnresolved(dining, 'dining_reservations', ['playerId', 'gioId']);
  checkUnresolved(regs, 'tournament_registrations', ['playerId', 'gioId']);
  checkUnresolved(ledger, 'loyalty_ledger', ['playerId', 'gioId']);
  checkUnresolved(referrals, 'referrals', ['referrerGioId', 'referredGioId']);

  // Also check booking notes for legacy unknown ID strings (like "(ID: GIO-...)")
  for (const b of bookings) {
    if (typeof b.notes === 'string') {
      const m = b.notes.match(/GIO-[A-Z0-9]+|PLAYER-[A-Z0-9]+/g);
      if (m) {
        for (const token of m) {
          if (!playerGioSet.has(token) && !existingMigrations.some((em) => em.oldGioId === token)) {
            unresolvedReferences.push({
              collection: 'bookings',
              docId: String(b.id),
              field: 'notes',
              value: token,
              note: `Legacy ID token inside booking note (booking.playerId=${b.playerId || 'none'})`,
            });
          }
        }
      }
    }
  }

  const previewItems: MigrationPreviewItem[] = [];
  const flaggedRecords: MigrationPreviewReport['flaggedRecords'] = [];
  const proposedIdsSeen = new Map<string, string>();
  const duplicateProposedIds: string[] = [];

  for (const p of sortedPlayers as any[]) {
    const mongoObjectId = String(p._id);
    const oldGioId = p.gioId || '';
    const audit = auditByPlayerId.get(p.id) || auditByMongoId.get(mongoObjectId);

    let seq: number;
    let proposedNewGioId: string;
    let firstName = '';
    let alreadyMigrated = false;
    let valid = true;
    let errorMsg: string | undefined;

    if (audit && audit.status === 'completed' && isNewFormatPlayerId(p.gioId)) {
      alreadyMigrated = true;
      seq = audit.sequenceNumber;
      proposedNewGioId = p.gioId;
      firstName = audit.extractedFirstName;
    } else if (isNewFormatPlayerId(p.gioId)) {
      alreadyMigrated = true;
      seq = parsePlayerIdSequence(p.gioId) || ++nextAvailableSeq;
      proposedNewGioId = p.gioId;
      const ext = extractFirstNameForId(p.name);
      firstName = ext.firstName || 'Unknown';
    } else {
      const ext = extractFirstNameForId(p.name);
      if (!ext.valid) {
        valid = false;
        errorMsg = ext.reason;
        seq = ++nextAvailableSeq;
        proposedNewGioId = `INVALID-${seq}`;
      } else {
        firstName = ext.firstName;
        // Allocate next unused sequence number
        do {
          nextAvailableSeq++;
        } while (existingSeqNumbers.has(nextAvailableSeq));
        existingSeqNumbers.add(nextAvailableSeq);
        seq = nextAvailableSeq;
        proposedNewGioId = formatPlayerId(firstName, seq);
      }
    }

    if (oldGioId && (oldGioCounts.get(oldGioId) || 0) > 1) {
      valid = false;
      errorMsg = `${errorMsg ? errorMsg + '; ' : ''}Duplicate existing old gioId: ${oldGioId}`;
    }

    if (valid) {
      const normProp = normalizeGioId(proposedNewGioId);
      if (proposedIdsSeen.has(normProp)) {
        duplicateProposedIds.push(proposedNewGioId);
        valid = false;
        errorMsg = `Duplicate proposed ID collision with ${proposedIdsSeen.get(normProp)}`;
      } else {
        proposedIdsSeen.set(normProp, p.id);
      }
    }

    if (!valid) {
      flaggedRecords.push({
        mongoObjectId,
        playerId: p.id,
        playerName: p.name || '(Missing Name)',
        oldGioId: oldGioId || '(Missing)',
        reason: errorMsg || 'Invalid player record',
      });
    }

    const oldMatchSet = new Set([oldGioId, audit?.oldGioId].filter(Boolean));
    const countMatchGio = (val?: string) => Boolean(val && oldMatchSet.has(val));

    const bookingsByPlayerId = bookings.filter((b) => b.playerId === p.id).length;
    const bookingsNotesRefs = bookings.filter(
      (b) => typeof b.notes === 'string' && Array.from(oldMatchSet).some((oid) => b.notes.includes(oid))
    ).length;
    const eventReservations = events.filter((e) => e.playerId === p.id || countMatchGio(e.gioId)).length;
    const diningReservations = dining.filter((d) => d.playerId === p.id || countMatchGio(d.gioId)).length;
    const tournamentRegistrations = regs.filter((r) => r.playerId === p.id || countMatchGio(r.gioId)).length;
    const loyaltyLedgerCount = ledger.filter((l) => l.playerId === p.id || countMatchGio(l.gioId)).length;
    const referralsCount = referrals.filter(
      (r) =>
        r.referrerPlayerId === p.id ||
        r.referredPlayerId === p.id ||
        countMatchGio(r.referrerGioId) ||
        countMatchGio(r.referredGioId)
    ).length;
    const crmReminders = reminders.filter((r) => r.playerId === p.id || countMatchGio(r.gioId)).length;
    const communicationLogs = comms.filter((c) => c.playerId === p.id || countMatchGio(c.gioId)).length;
    const automationEventsCount = autoEvents.filter(
      (a) =>
        a.entityId === p.id ||
        a.payload?.playerId === p.id ||
        countMatchGio(a.payload?.gioId)
    ).length;
    const adminNotificationsRefs = notifications.filter((n) => {
      const txt = `${n.title || ''} ${n.details || ''}`;
      return Array.from(oldMatchSet).some((oid) => txt.includes(oid));
    }).length;

    previewItems.push({
      sequenceNumber: seq,
      mongoObjectId,
      playerId: p.id,
      playerName: p.name,
      phone: p.phone,
      status: p.status,
      createdAt: p.createdAt,
      oldGioId,
      extractedFirstName: firstName,
      proposedNewGioId,
      alreadyMigrated,
      valid,
      error: errorMsg,
      relatedRecords: {
        bookingsByPlayerId,
        bookingsNotesRefs,
        eventReservations,
        diningReservations,
        tournamentRegistrations,
        loyaltyLedger: loyaltyLedgerCount,
        referrals: referralsCount,
        crmReminders,
        communicationLogs,
        automationEvents: automationEventsCount,
        adminNotificationsRefs,
      },
    });
  }

  return {
    timestamp: new Date().toISOString(),
    totalPlayers: sortedPlayers.length,
    eligibleToMigrate: previewItems.filter((i) => !i.alreadyMigrated && i.valid).length,
    alreadyMigratedCount: previewItems.filter((i) => i.alreadyMigrated).length,
    flaggedCount: flaggedRecords.length,
    flaggedRecords,
    unresolvedReferences,
    proposedUniqueCheckPassed: duplicateProposedIds.length === 0,
    duplicateProposedIds,
    finalSequenceCounterValue: Math.max(nextAvailableSeq, maxSeqAssigned, counterSeq),
    previewItems,
  };
}

export async function executePlayerIdMigration(
  db: Db,
  client: MongoClient,
  options?: { skipBackup?: boolean }
): Promise<{
  success: boolean;
  backupInfo?: Awaited<ReturnType<typeof createFullDatabaseBackup>>;
  preview: MigrationPreviewReport;
  migratedCount: number;
  alreadyMigratedCount: number;
  updatedReferences: Record<string, number>;
  finalCounterValue: number;
  errors: string[];
}> {
  // 1. Mandatory pre-migration backup
  let backupInfo: Awaited<ReturnType<typeof createFullDatabaseBackup>> | undefined;
  if (!options?.skipBackup) {
    backupInfo = await createFullDatabaseBackup(db);
    if (!backupInfo || !fs.existsSync(path.join(backupInfo.backupDir, '_backup_manifest.json'))) {
      throw new Error('Backup confirmation failed! Aborting live migration.');
    }
  }

  // 2. Generate & validate preview
  const preview = await generateMigrationPreview(db);
  if (preview.flaggedCount > 0 || !preview.proposedUniqueCheckPassed) {
    return {
      success: false,
      backupInfo,
      preview,
      migratedCount: 0,
      alreadyMigratedCount: preview.alreadyMigratedCount,
      updatedReferences: {},
      finalCounterValue: preview.finalSequenceCounterValue,
      errors: [
        `Validation failed: ${preview.flaggedCount} flagged record(s), duplicateProposedIds=${preview.duplicateProposedIds.length}`,
      ],
    };
  }

  const auditCol = db.collection<MigrationAuditRecord>(AUDIT_COLLECTION);
  await auditCol.createIndex({ playerId: 1 }, { unique: true });
  await auditCol.createIndex({ oldGioId: 1 });
  await auditCol.createIndex({ newGioId: 1 }, { unique: true });

  const playersCol = db.collection<Player>('players');
  const nowIso = new Date().toISOString();

  // Build full oldToNew mapping (including previously migrated items in audit log for crash recovery!)
  const oldToNewMap = new Map<string, string>();
  const playerIdToItemMap = new Map<string, MigrationPreviewItem>();
  const existingAudits = await auditCol.find({}).toArray();
  for (const aud of existingAudits) {
    if (aud.oldGioId && aud.newGioId && aud.oldGioId !== aud.newGioId) {
      oldToNewMap.set(aud.oldGioId, aud.newGioId);
    }
  }
  for (const item of preview.previewItems) {
    playerIdToItemMap.set(item.playerId, item);
    if (item.oldGioId && item.proposedNewGioId && item.oldGioId !== item.proposedNewGioId) {
      oldToNewMap.set(item.oldGioId, item.proposedNewGioId);
    }
  }

  let migratedCount = 0;
  const errors: string[] = [];

  // Temporarily ensure we avoid swap collisions if any, though legacy IDs start with GIO- and new start with GC-.
  const session = client.startSession();
  let useTransaction = true;

  const runMigrationWork = async () => {
    // 3. Migrate player documents in deterministic order
    for (const item of preview.previewItems) {
      if (item.alreadyMigrated) {
        // Ensure audit log entry exists even if interrupted right after updating player doc
        await auditCol.updateOne(
          { playerId: item.playerId },
          {
            $set: {
              status: 'completed',
              updatedAt: nowIso,
            },
            $setOnInsert: {
              playerId: item.playerId,
              mongoObjectId: item.mongoObjectId,
              playerName: item.playerName,
              extractedFirstName: item.extractedFirstName,
              oldGioId: item.oldGioId,
              newGioId: item.proposedNewGioId,
              normalizedNewGioId: normalizeGioId(item.proposedNewGioId),
              sequenceNumber: item.sequenceNumber,
              migratedAt: nowIso,
            },
          },
          { upsert: true }
        );
        continue;
      }

      // Write audit record first ('in_progress') for crash recoverability
      await auditCol.updateOne(
        { playerId: item.playerId },
        {
          $setOnInsert: {
            playerId: item.playerId,
            mongoObjectId: item.mongoObjectId,
            playerName: item.playerName,
            extractedFirstName: item.extractedFirstName,
            oldGioId: item.oldGioId,
            newGioId: item.proposedNewGioId,
            normalizedNewGioId: normalizeGioId(item.proposedNewGioId),
            sequenceNumber: item.sequenceNumber,
            migratedAt: nowIso,
          },
          $set: {
            status: 'in_progress',
            updatedAt: nowIso,
          },
        },
        { upsert: true }
      );

      // Update player document preserving _id and all stats/loyalty/notes/bookings
      const objectIdFilter = ObjectId.isValid(item.mongoObjectId)
        ? { _id: new ObjectId(item.mongoObjectId) }
        : { id: item.playerId };

      const playerUpdateDoc: any = {
        $set: {
          gioId: item.proposedNewGioId,
          normalizedGioId: normalizeGioId(item.proposedNewGioId),
          updatedAt: nowIso,
        },
      };
      if (item.oldGioId && !isNewFormatPlayerId(item.oldGioId)) {
        playerUpdateDoc.$addToSet = { legacyGioIds: item.oldGioId };
      }

      await playersCol.updateOne(objectIdFilter as any, playerUpdateDoc);

      migratedCount++;
    }

    // Update players' own referredBy or notes if referencing migrated old IDs
    const allUpdatedPlayers = await playersCol.find({}).toArray();
    for (const p of allUpdatedPlayers as any[]) {
      const sets: any = {};
      if (p.referredBy && oldToNewMap.has(p.referredBy)) {
        sets.referredBy = oldToNewMap.get(p.referredBy);
      }
      if (Array.isArray(p.notes) && p.notes.length > 0) {
        let notesChanged = false;
        const newNotes = p.notes.map((n: any) => {
          if (n && typeof n.text === 'string') {
            const rep = replaceOldIdTokens(n.text, oldToNewMap);
            if (rep.changed) {
              notesChanged = true;
              return { ...n, text: rep.updated };
            }
          }
          return n;
        });
        if (notesChanged) sets.notes = newNotes;
      }
      if (Object.keys(sets).length > 0) {
        await playersCol.updateOne({ _id: p._id }, { $set: sets });
      }
    }

    // 4. Update EVERY related collection
    const updatedReferences: Record<string, number> = {
      bookings: 0,
      bookingsNotes: 0,
      event_reservations: 0,
      dining_reservations: 0,
      tournament_registrations: 0,
      tournament_results: 0,
      hall_of_fame: 0,
      loyalty_ledger: 0,
      referrals: 0,
      crm_reminders: 0,
      communication_logs: 0,
      automation_events: 0,
      admin_notifications: 0,
      recurring_schedules: 0,
    };

    // 4a. Bookings: attach gioId + playerMongoId + update notes
    const bookingsDocs = await db.collection('bookings').find({}).toArray();
    for (const b of bookingsDocs) {
      const sets: any = {};
      const item = b.playerId ? playerIdToItemMap.get(b.playerId) : undefined;
      if (item) {
        if (b.gioId !== item.proposedNewGioId) sets.gioId = item.proposedNewGioId;
        if (b.playerMongoId !== item.mongoObjectId) sets.playerMongoId = item.mongoObjectId;
      } else if (b.gioId && oldToNewMap.has(b.gioId)) {
        sets.gioId = oldToNewMap.get(b.gioId);
      }
      if (typeof b.notes === 'string') {
        const rep = replaceOldIdTokens(b.notes, oldToNewMap);
        if (rep.changed) {
          sets.notes = rep.updated;
          updatedReferences.bookingsNotes++;
        }
      }
      if (Object.keys(sets).length > 0) {
        await db.collection('bookings').updateOne({ _id: b._id }, { $set: sets });
        updatedReferences.bookings++;
      }
    }

    // 4b. Event & Dining Reservations
    for (const colName of ['event_reservations', 'dining_reservations'] as const) {
      const docs = await db.collection(colName).find({}).toArray();
      for (const doc of docs) {
        const sets: any = {};
        const item = doc.playerId ? playerIdToItemMap.get(doc.playerId) : undefined;
        if (item) {
          if (doc.gioId !== item.proposedNewGioId) sets.gioId = item.proposedNewGioId;
          if (doc.playerMongoId !== item.mongoObjectId) sets.playerMongoId = item.mongoObjectId;
        } else if (doc.gioId && oldToNewMap.has(doc.gioId)) {
          sets.gioId = oldToNewMap.get(doc.gioId);
        }
        for (const textField of ['additionalMessage', 'specialRequests', 'notes']) {
          if (typeof doc[textField] === 'string') {
            const rep = replaceOldIdTokens(doc[textField], oldToNewMap);
            if (rep.changed) sets[textField] = rep.updated;
          }
        }
        if (Object.keys(sets).length > 0) {
          await db.collection(colName).updateOne({ _id: doc._id }, { $set: sets });
          updatedReferences[colName]++;
        }
      }
    }

    // 4c. Tournament Registrations
    const regDocs = await db.collection('tournament_registrations').find({}).toArray();
    for (const r of regDocs) {
      const sets: any = {};
      const item = r.playerId ? playerIdToItemMap.get(r.playerId) : undefined;
      if (item) {
        if (r.gioId !== item.proposedNewGioId) sets.gioId = item.proposedNewGioId;
        if (r.playerMongoId !== item.mongoObjectId) sets.playerMongoId = item.mongoObjectId;
      } else if (r.gioId && oldToNewMap.has(r.gioId)) {
        sets.gioId = oldToNewMap.get(r.gioId);
      }
      if (typeof r.inGameId === 'string' && oldToNewMap.has(r.inGameId)) {
        sets.inGameId = oldToNewMap.get(r.inGameId);
      }
      if (Array.isArray(r.teammates) && r.teammates.length > 0) {
        let tmChanged = false;
        const newTms = r.teammates.map((tm: any) => {
          const updatedTm = { ...tm };
          const tmItem = tm.playerId ? playerIdToItemMap.get(tm.playerId) : undefined;
          if (tmItem && updatedTm.gioId !== tmItem.proposedNewGioId) {
            updatedTm.gioId = tmItem.proposedNewGioId;
            tmChanged = true;
          }
          if (typeof tm.inGameId === 'string' && oldToNewMap.has(tm.inGameId)) {
            updatedTm.inGameId = oldToNewMap.get(tm.inGameId);
            tmChanged = true;
          }
          return updatedTm;
        });
        if (tmChanged) sets.teammates = newTms;
      }
      if (Object.keys(sets).length > 0) {
        await db.collection('tournament_registrations').updateOne({ _id: r._id }, { $set: sets });
        updatedReferences.tournament_registrations++;
      }
    }

    // 4d. Tournament Results & Hall of Fame
    const resultDocs = await db.collection('tournament_results').find({}).toArray();
    for (const res of resultDocs) {
      if (Array.isArray(res.standings)) {
        let changed = false;
        const nextStandings = res.standings.map((st: any) => {
          const next = { ...st };
          const item = st.playerId ? playerIdToItemMap.get(st.playerId) : undefined;
          if (item && st.gioId !== item.proposedNewGioId) {
            next.gioId = item.proposedNewGioId;
            changed = true;
          } else if (st.gioId && oldToNewMap.has(st.gioId)) {
            next.gioId = oldToNewMap.get(st.gioId);
            changed = true;
          }
          if (typeof st.inGameId === 'string' && oldToNewMap.has(st.inGameId)) {
            next.inGameId = oldToNewMap.get(st.inGameId);
            changed = true;
          }
          return next;
        });
        if (changed) {
          await db.collection('tournament_results').updateOne({ _id: res._id }, { $set: { standings: nextStandings } });
          updatedReferences.tournament_results++;
        }
      }
    }

    const hofDocs = await db.collection('hall_of_fame').find({}).toArray();
    for (const h of hofDocs) {
      const sets: any = {};
      const item = h.playerId ? playerIdToItemMap.get(h.playerId) : undefined;
      if (item && h.gioId !== item.proposedNewGioId) {
        sets.gioId = item.proposedNewGioId;
      } else if (h.gioId && oldToNewMap.has(h.gioId)) {
        sets.gioId = oldToNewMap.get(h.gioId);
      }
      if (Object.keys(sets).length > 0) {
        await db.collection('hall_of_fame').updateOne({ _id: h._id }, { $set: sets });
        updatedReferences.hall_of_fame++;
      }
    }

    // 4e. Loyalty Ledger, CRM Reminders, Communication Logs
    for (const colName of ['loyalty_ledger', 'crm_reminders', 'communication_logs'] as const) {
      const docs = await db.collection(colName).find({}).toArray();
      for (const doc of docs) {
        const sets: any = {};
        const item = doc.playerId ? playerIdToItemMap.get(doc.playerId) : undefined;
        if (item && doc.gioId !== item.proposedNewGioId) {
          sets.gioId = item.proposedNewGioId;
        } else if (doc.gioId && oldToNewMap.has(doc.gioId)) {
          sets.gioId = oldToNewMap.get(doc.gioId);
        }
        for (const tf of ['reason', 'title', 'description', 'notes', 'messagePreview']) {
          if (typeof doc[tf] === 'string') {
            const rep = replaceOldIdTokens(doc[tf], oldToNewMap);
            if (rep.changed) sets[tf] = rep.updated;
          }
        }
        if (Object.keys(sets).length > 0) {
          await db.collection(colName).updateOne({ _id: doc._id }, { $set: sets });
          updatedReferences[colName]++;
        }
      }
    }

    // 4f. Referrals
    const referralDocs = await db.collection('referrals').find({}).toArray();
    for (const rf of referralDocs) {
      const sets: any = {};
      const referrerItem = rf.referrerPlayerId ? playerIdToItemMap.get(rf.referrerPlayerId) : undefined;
      const referredItem = rf.referredPlayerId ? playerIdToItemMap.get(rf.referredPlayerId) : undefined;
      if (referrerItem && rf.referrerGioId !== referrerItem.proposedNewGioId) {
        sets.referrerGioId = referrerItem.proposedNewGioId;
      } else if (rf.referrerGioId && oldToNewMap.has(rf.referrerGioId)) {
        sets.referrerGioId = oldToNewMap.get(rf.referrerGioId);
      }
      if (referredItem && rf.referredGioId !== referredItem.proposedNewGioId) {
        sets.referredGioId = referredItem.proposedNewGioId;
      } else if (rf.referredGioId && oldToNewMap.has(rf.referredGioId)) {
        sets.referredGioId = oldToNewMap.get(rf.referredGioId);
      }
      if (rf.referralCodeUsed && oldToNewMap.has(rf.referralCodeUsed)) {
        sets.referralCodeUsed = oldToNewMap.get(rf.referralCodeUsed);
      }
      if (rf.referralCode && oldToNewMap.has(rf.referralCode)) {
        sets.referralCode = oldToNewMap.get(rf.referralCode);
      }
      if (Object.keys(sets).length > 0) {
        await db.collection('referrals').updateOne({ _id: rf._id }, { $set: sets });
        updatedReferences.referrals++;
      }
    }

    // 4g. Automation Events
    const evtDocs = await db.collection('automation_events').find({}).toArray();
    for (const evt of evtDocs) {
      const p = evt.payload || {};
      const sets: any = {};
      const linkedPlayerId = p.playerId || (evt.entityType === 'player' ? evt.entityId : undefined);
      const item = linkedPlayerId ? playerIdToItemMap.get(linkedPlayerId) : undefined;

      if (item && p.gioId !== item.proposedNewGioId) {
        sets['payload.gioId'] = item.proposedNewGioId;
      } else if (p.gioId && oldToNewMap.has(p.gioId)) {
        sets['payload.gioId'] = oldToNewMap.get(p.gioId);
      }
      if (p.referrerGioId && oldToNewMap.has(p.referrerGioId)) {
        sets['payload.referrerGioId'] = oldToNewMap.get(p.referrerGioId);
      }
      if (p.referredGioId && oldToNewMap.has(p.referredGioId)) {
        sets['payload.referredGioId'] = oldToNewMap.get(p.referredGioId);
      }
      if (Object.keys(sets).length > 0) {
        await db.collection('automation_events').updateOne({ _id: evt._id }, { $set: sets });
        updatedReferences.automation_events++;
      }
    }

    // 4h. Admin Notifications & Recurring Schedules
    const notifDocs = await db.collection('admin_notifications').find({}).toArray();
    for (const n of notifDocs) {
      const sets: any = {};
      if (typeof n.title === 'string') {
        const rep = replaceOldIdTokens(n.title, oldToNewMap);
        if (rep.changed) sets.title = rep.updated;
      }
      if (typeof n.details === 'string') {
        const rep = replaceOldIdTokens(n.details, oldToNewMap);
        if (rep.changed) sets.details = rep.updated;
      }
      if (Object.keys(sets).length > 0) {
        await db.collection('admin_notifications').updateOne({ _id: n._id }, { $set: sets });
        updatedReferences.admin_notifications++;
      }
    }

    const recDocs = await db.collection('recurring_schedules').find({}).toArray();
    for (const rec of recDocs) {
      const sets: any = {};
      const item = rec.playerId ? playerIdToItemMap.get(rec.playerId) : undefined;
      if (item && rec.gioId !== item.proposedNewGioId) {
        sets.gioId = item.proposedNewGioId;
      } else if (rec.gioId && oldToNewMap.has(rec.gioId)) {
        sets.gioId = oldToNewMap.get(rec.gioId);
      }
      if (typeof rec.notes === 'string') {
        const rep = replaceOldIdTokens(rec.notes, oldToNewMap);
        if (rep.changed) sets.notes = rep.updated;
      }
      if (Object.keys(sets).length > 0) {
        await db.collection('recurring_schedules').updateOne({ _id: rec._id }, { $set: sets });
        updatedReferences.recurring_schedules++;
      }
    }

    // 5. Mark all audit entries completed
    for (const item of preview.previewItems) {
      await auditCol.updateOne(
        { playerId: item.playerId },
        {
          $set: {
            status: 'completed',
            updatedAt: new Date().toISOString(),
          },
        }
      );
    }

    // 6. Initialize / Advance atomic global sequence counter
    const finalCounterValue = await playerIdService.ensureCounterAtLeast(db, preview.finalSequenceCounterValue);

    return { updatedReferences, finalCounterValue };
  };

  let runResult: { updatedReferences: Record<string, number>; finalCounterValue: number };

  try {
    await session.withTransaction(async () => {
      // MongoDB transactions work on replica sets (Atlas M0/M10+)
      runResult = await runMigrationWork();
    });
  } catch (txErr: any) {
    // Fallback cleanly if local standalone MongoDB doesn't support multi-doc transactions
    if (
      String(txErr?.message || '').includes('Transaction numbers are only allowed on a replica set') ||
      String(txErr?.message || '').includes('sessions are not supported')
    ) {
      useTransaction = false;
      runResult = await runMigrationWork();
    } else {
      throw txErr;
    }
  } finally {
    await session.endSession();
  }

  return {
    success: true,
    backupInfo,
    preview,
    migratedCount,
    alreadyMigratedCount: preview.alreadyMigratedCount,
    updatedReferences: runResult!.updatedReferences,
    finalCounterValue: runResult!.finalCounterValue,
    errors,
  };
}

export async function verifyPostMigrationDatabase(db: Db): Promise<{
  passed: boolean;
  totalPlayers: number;
  allPlayersNewFormat: boolean;
  uniqueNewIdsCount: number;
  staleOldIdsInPlayers: string[];
  staleOldIdsInRelatedCollections: Array<{ collection: string; docId: string; oldGioId: string; field: string }>;
  counterValue: number;
  auditCount: number;
}> {
  const players = await db.collection<Player>('players').find({}).toArray();
  const audits = await db.collection<MigrationAuditRecord>(AUDIT_COLLECTION).find({}).toArray();
  const counterDoc = await db.collection('counters').findOne({ _id: PLAYER_ID_COUNTER_NAME as any });

  const oldIds = new Set(audits.map((a) => a.oldGioId).filter((id) => id && !isNewFormatPlayerId(id)));
  const staleOldIdsInPlayers: string[] = [];
  const uniqueNewIds = new Set<string>();

  for (const p of players) {
    if (!isNewFormatPlayerId(p.gioId)) {
      staleOldIdsInPlayers.push(`${p.id}:${p.gioId}`);
    } else {
      uniqueNewIds.add(normalizeGioId(p.gioId));
    }
  }

  const staleOldIdsInRelatedCollections: Array<{ collection: string; docId: string; oldGioId: string; field: string }> = [];
  const colsToCheck = [
    'bookings',
    'event_reservations',
    'dining_reservations',
    'tournament_registrations',
    'tournament_results',
    'hall_of_fame',
    'loyalty_ledger',
    'referrals',
    'crm_reminders',
    'communication_logs',
    'automation_events',
    'admin_notifications',
    'recurring_schedules',
  ];

  for (const colName of colsToCheck) {
    const docs = await db.collection(colName).find({}).toArray();
    for (const doc of docs) {
      const scanVal = (val: any, fieldPath: string) => {
        if (typeof val === 'string') {
          for (const oid of oldIds) {
            if (val === oid || new RegExp(`(?<![A-Za-z0-9-])${escapeRegex(oid)}(?![A-Za-z0-9-])`).test(val)) {
              staleOldIdsInRelatedCollections.push({
                collection: colName,
                docId: String(doc.id || doc._id),
                oldGioId: oid,
                field: fieldPath,
              });
            }
          }
        } else if (Array.isArray(val)) {
          val.forEach((v, idx) => scanVal(v, `${fieldPath}[${idx}]`));
        } else if (val && typeof val === 'object') {
          for (const [k, v] of Object.entries(val)) {
            scanVal(v, fieldPath ? `${fieldPath}.${k}` : k);
          }
        }
      };
      scanVal(doc, '');
    }
  }

  const passed =
    staleOldIdsInPlayers.length === 0 &&
    staleOldIdsInRelatedCollections.length === 0 &&
    uniqueNewIds.size === players.length &&
    (counterDoc?.seq ?? 0) >= players.length;

  return {
    passed,
    totalPlayers: players.length,
    allPlayersNewFormat: staleOldIdsInPlayers.length === 0,
    uniqueNewIdsCount: uniqueNewIds.size,
    staleOldIdsInPlayers,
    staleOldIdsInRelatedCollections,
    counterValue: counterDoc?.seq ?? 0,
    auditCount: audits.length,
  };
}

// CLI Execution Entrypoint
const isDirectExecution = process.argv[1] && process.argv[1].endsWith('migratePlayerIds.ts');
if (isDirectExecution) {
  (async () => {
    const mode = process.argv.find((a) => ['--backup', '--preview', '--execute', '--verify'].includes(a)) || '--preview';
    if (!config.mongoUri) {
      console.error('❌ MONGODB_URI is not configured in .env');
      process.exit(1);
    }

    const client = new MongoClient(config.mongoUri);
    await client.connect();
    const db = client.db(config.dbName);

    try {
      if (mode === '--backup') {
        console.log('💾 Creating complete database backup...');
        const info = await createFullDatabaseBackup(db);
        console.log('✅ Backup Complete:');
        console.log(`   - Disk Directory: ${info.backupDir}`);
        console.log(`   - MongoDB Snapshot Collection: ${info.mongoSnapshotCollection}`);
        console.log(`   - Collections Backed Up: ${info.collectionsCount}`);
        console.log(`   - Total Documents: ${info.totalDocuments}`);
        console.log('   - Manifest:', JSON.stringify(info.manifest, null, 2));
      } else if (mode === '--preview') {
        console.log('🔍 Generating Migration Preview & Integrity Check...\n');
        const report = await generateMigrationPreview(db);
        console.log(`Total Players Found: ${report.totalPlayers}`);
        console.log(`Eligible to Migrate: ${report.eligibleToMigrate}`);
        console.log(`Already Migrated: ${report.alreadyMigratedCount}`);
        console.log(`Flagged / Invalid Records: ${report.flaggedCount}`);
        console.log(`All Proposed New IDs Unique: ${report.proposedUniqueCheckPassed}`);
        console.log(`Projected Final Global Counter Value: ${report.finalSequenceCounterValue}\n`);

        console.log('--- Preview Mapping (FirstName + Sequential ID) ---');
        for (const item of report.previewItems) {
          console.log(
            `  #${String(item.sequenceNumber).padStart(3, '0')} | _id=${item.mongoObjectId} | ${item.playerName.padEnd(20)} | ${item.oldGioId.padEnd(11)} -> ${item.proposedNewGioId.padEnd(16)} | valid=${item.valid} | refs(bk=${item.relatedRecords.bookingsByPlayerId}, notes=${item.relatedRecords.bookingsNotesRefs}, reg=${item.relatedRecords.tournamentRegistrations}, loy=${item.relatedRecords.loyaltyLedger}, din=${item.relatedRecords.diningReservations}, evt=${item.relatedRecords.eventReservations}, auto=${item.relatedRecords.automationEvents})`
          );
        }

        if (report.flaggedRecords.length > 0) {
          console.log('\n⚠️ FLAGGED RECORDS REQUIRING ADMIN REVIEW:');
          console.log(JSON.stringify(report.flaggedRecords, null, 2));
        }
        if (report.unresolvedReferences.length > 0) {
          console.log('\nℹ️ UNRESOLVED REFERENCES / HISTORICAL NOTES REPORT:');
          console.log(JSON.stringify(report.unresolvedReferences, null, 2));
        }
      } else if (mode === '--execute') {
        console.log('🚀 Executing Safe Idempotent Player ID Migration...');
        const result = await executePlayerIdMigration(db, client);
        console.log('\n--- Migration Execution Report ---');
        console.log('Success:', result.success);
        console.log('Backup Directory:', result.backupInfo?.backupDir);
        console.log('Mongo Snapshot Collection:', result.backupInfo?.mongoSnapshotCollection);
        console.log('Total Players:', result.preview.totalPlayers);
        console.log('Newly Migrated:', result.migratedCount);
        console.log('Already Migrated:', result.alreadyMigratedCount);
        console.log('Updated References:', JSON.stringify(result.updatedReferences, null, 2));
        console.log('Final Global Counter Value:', result.finalCounterValue);
        if (!result.success) {
          console.error('Errors:', result.errors);
          process.exit(1);
        }
      } else if (mode === '--verify') {
        console.log('🔎 Verifying Post-Migration Database Integrity...');
        const ver = await verifyPostMigrationDatabase(db);
        console.log(JSON.stringify(ver, null, 2));
        if (!ver.passed) {
          process.exit(1);
        }
      }
    } finally {
      await client.close();
    }
  })().catch((err) => {
    console.error('❌ Migration script error:', err);
    process.exit(1);
  });
}
