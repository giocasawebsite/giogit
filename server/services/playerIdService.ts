import fs from 'node:fs';
import path from 'node:path';
import { Db } from 'mongodb';

export const PLAYER_ID_COUNTER_NAME = 'player_id_seq';

export interface CounterDoc {
  _id: string;
  seq: number;
  prefix?: string;
  updatedAt?: string;
}

export interface ExtractedFirstNameResult {
  valid: boolean;
  firstName: string;
  reason?: string;
}

const DEFAULT_COUNTERS_FILE = path.join(process.cwd(), 'server', 'data', 'counters.json');

// Async mutex for file fallback mode concurrency safety
const fileLocks = new Map<string, Promise<any>>();
function acquireFileLock<T>(key: string, fn: () => Promise<T>): Promise<T> {
  const prev = fileLocks.get(key) || Promise.resolve();
  const next = prev.then(fn, fn);
  fileLocks.set(
    key,
    next.catch(() => {})
  );
  return next;
}

/**
 * Extracts the complete first name cleanly while preserving exact capitalization.
 * Strips diacritics and removes non-alphabetic characters from the first token.
 * Rejects missing or ambiguous/symbol-only leading tokens instead of inventing names.
 */
export function extractFirstNameForId(fullName?: string | null): ExtractedFirstNameResult {
  if (!fullName || typeof fullName !== 'string') {
    return { valid: false, firstName: '', reason: 'Missing player name' };
  }

  const trimmed = fullName.trim().replace(/\s+/g, ' ');
  if (!trimmed) {
    return { valid: false, firstName: '', reason: 'Blank player name' };
  }

  const normalized = trimmed.normalize('NFKD').replace(/[\u0300-\u036f]/g, '');
  const tokens = normalized.split(' ').filter(Boolean);
  if (tokens.length === 0) {
    return { valid: false, firstName: '', reason: 'No valid tokens in player name' };
  }

  const rawFirstToken = tokens[0];
  // Remove punctuation like apostrophes/hyphens while preserving ASCII letters
  const lettersOnly = rawFirstToken.replace(/[^A-Za-z]/g, '');
  if (!lettersOnly || lettersOnly.length < 1) {
    return {
      valid: false,
      firstName: '',
      reason: `Ambiguous or non-alphabetic first token "${rawFirstToken}" in name "${trimmed}"`,
    };
  }

  // Flag suspicious pure punctuation or digits mixed into the first token
  if (/^\d/.test(rawFirstToken)) {
    return {
      valid: false,
      firstName: '',
      reason: `Leading numeric token "${rawFirstToken}" in name "${trimmed}"`,
    };
  }

  return {
    valid: true,
    firstName: lettersOnly,
  };
}

/**
 * Formats sequence number:
 * 1-9 -> 001-009
 * 10-99 -> 010-099
 * 100+ -> 100, 101, ..., 1000, ...
 */
export function formatSequenceNumber(seq: number): string {
  if (!Number.isInteger(seq) || seq < 1) {
    throw new Error(`Invalid player sequence number: ${seq}`);
  }
  return String(seq).padStart(3, '0');
}

/**
 * Constructs GC-[CompleteFirstName][GlobalSequentialNumber]
 */
export function formatPlayerId(firstName: string, seq: number): string {
  const cleanName = firstName.replace(/[^A-Za-z]/g, '');
  if (!cleanName) {
    throw new Error('Cannot format Player ID without a valid alphabetic first name.');
  }
  return `GC-${cleanName}${formatSequenceNumber(seq)}`;
}

/**
 * Normalizes a GioCasa Player ID for case-insensitive uniqueness checks and lookups.
 * e.g. "GC-Sahil001" -> "GCSAHIL001"
 */
export function normalizeGioId(gioId: string): string {
  return (gioId || '').trim().replace(/[^A-Za-z0-9]/g, '').toUpperCase();
}

/**
 * Checks whether a Player ID already conforms to the canonical GC-[FirstName][Seq] format.
 */
export function isNewFormatPlayerId(gioId?: string | null): boolean {
  if (!gioId || typeof gioId !== 'string') return false;
  return /^GC-[A-Za-z]+\d{3,}$/.test(gioId.trim());
}

/**
 * Parses the numeric sequence from a GC-[FirstName][Seq] ID.
 */
export function parsePlayerIdSequence(gioId?: string | null): number | null {
  if (!gioId || typeof gioId !== 'string') return null;
  const match = gioId.trim().match(/^GC-[A-Za-z]+(\d{3,})$/);
  if (!match) return null;
  const parsed = parseInt(match[1], 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

class PlayerIdService {
  /**
   * Atomically increments the global sequence counter in MongoDB (`counters` collection)
   * or file-backed fallback store (`counters.json`).
   * Guarantees zero duplicates under concurrent registrations and never reuses deleted sequence numbers.
   */
  async getNextSequenceNumber(
    db: Db | null,
    options?: { fileCounterPath?: string; minBaseline?: number }
  ): Promise<number> {
    const nowIso = new Date().toISOString();

    if (db) {
      const countersCol = db.collection<CounterDoc>('counters');
      const minBaseline = options?.minBaseline ?? 0;

      // Ensure baseline exists first if needed without resetting an existing higher counter
      const existingCounter = await countersCol.findOne({ _id: PLAYER_ID_COUNTER_NAME });
      if (!existingCounter) {
        try {
          await countersCol.updateOne(
            { _id: PLAYER_ID_COUNTER_NAME },
            {
              $setOnInsert: {
                _id: PLAYER_ID_COUNTER_NAME,
                seq: minBaseline,
                prefix: 'GC-',
                updatedAt: nowIso,
              },
            },
            { upsert: true }
          );
        } catch (err: any) {
          // Ignore E11000 duplicate key race condition on initial creation
          if (err?.code !== 11000) throw err;
        }
      } else if (minBaseline > existingCounter.seq) {
        await countersCol.updateOne(
          { _id: PLAYER_ID_COUNTER_NAME, seq: { $lt: minBaseline } },
          { $set: { seq: minBaseline, updatedAt: nowIso } }
        );
      }

      // Single-document atomic increment in MongoDB
      const res = await countersCol.findOneAndUpdate(
        { _id: PLAYER_ID_COUNTER_NAME },
        {
          $inc: { seq: 1 },
          $set: { prefix: 'GC-', updatedAt: nowIso },
        },
        {
          upsert: true,
          returnDocument: 'after',
        }
      );

      if (!res || typeof res.seq !== 'number') {
        throw new Error('Failed to atomically increment global player sequence counter.');
      }
      return res.seq;
    }

    // Fallback file counter mode (concurrency-safe via lock queue)
    const counterFile = options?.fileCounterPath || DEFAULT_COUNTERS_FILE;
    return acquireFileLock(`counter_${counterFile}`, async () => {
      const dir = path.dirname(counterFile);
      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
      }

      let data: Record<string, number> = {};
      if (fs.existsSync(counterFile)) {
        try {
          data = JSON.parse(fs.readFileSync(counterFile, 'utf-8'));
        } catch {
          data = {};
        }
      }

      const current = Math.max(
        typeof data[PLAYER_ID_COUNTER_NAME] === 'number' ? data[PLAYER_ID_COUNTER_NAME] : 0,
        options?.minBaseline ?? 0
      );
      const next = current + 1;
      data[PLAYER_ID_COUNTER_NAME] = next;
      fs.writeFileSync(counterFile, JSON.stringify(data, null, 2), 'utf-8');
      return next;
    });
  }

  /**
   * Reads the current global counter value without incrementing.
   */
  async getCurrentSequenceNumber(
    db: Db | null,
    fileCounterPath: string = DEFAULT_COUNTERS_FILE
  ): Promise<number> {
    if (db) {
      const doc = await db.collection<CounterDoc>('counters').findOne({ _id: PLAYER_ID_COUNTER_NAME });
      return doc?.seq ?? 0;
    }
    if (fs.existsSync(fileCounterPath)) {
      try {
        const data = JSON.parse(fs.readFileSync(fileCounterPath, 'utf-8'));
        return typeof data[PLAYER_ID_COUNTER_NAME] === 'number' ? data[PLAYER_ID_COUNTER_NAME] : 0;
      } catch {
        return 0;
      }
    }
    return 0;
  }

  /**
   * Ensures the global sequence counter is at least `minSeq` (used after migration
   * so new players continue at N + 1 and never reset).
   */
  async ensureCounterAtLeast(
    db: Db | null,
    minSeq: number,
    fileCounterPath: string = DEFAULT_COUNTERS_FILE
  ): Promise<number> {
    const nowIso = new Date().toISOString();

    if (db) {
      const countersCol = db.collection<CounterDoc>('counters');
      const existing = await countersCol.findOne({ _id: PLAYER_ID_COUNTER_NAME });
      if (!existing) {
        await countersCol.updateOne(
          { _id: PLAYER_ID_COUNTER_NAME },
          { $setOnInsert: { _id: PLAYER_ID_COUNTER_NAME, seq: minSeq, prefix: 'GC-', updatedAt: nowIso } },
          { upsert: true }
        );
        return minSeq;
      }
      if (existing.seq < minSeq) {
        const updated = await countersCol.findOneAndUpdate(
          { _id: PLAYER_ID_COUNTER_NAME, seq: { $lt: minSeq } },
          { $set: { seq: minSeq, prefix: 'GC-', updatedAt: nowIso } },
          { returnDocument: 'after' }
        );
        return updated?.seq ?? minSeq;
      }
      return existing.seq;
    }

    return acquireFileLock(`counter_${fileCounterPath}`, async () => {
      const dir = path.dirname(fileCounterPath);
      if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
      let data: Record<string, number> = {};
      if (fs.existsSync(fileCounterPath)) {
        try {
          data = JSON.parse(fs.readFileSync(fileCounterPath, 'utf-8'));
        } catch {
          data = {};
        }
      }
      const next = Math.max(data[PLAYER_ID_COUNTER_NAME] || 0, minSeq);
      data[PLAYER_ID_COUNTER_NAME] = next;
      fs.writeFileSync(fileCounterPath, JSON.stringify(data, null, 2), 'utf-8');
      return next;
    });
  }

  /**
   * Generates the next canonical Player ID using the centralized global counter.
   * Ensures valid alphabetic first name before allocating a counter value.
   */
  async generateNextPlayerId(
    db: Db | null,
    fullName: string,
    options?: { fileCounterPath?: string; minBaseline?: number }
  ): Promise<{
    gioId: string;
    normalizedGioId: string;
    firstName: string;
    sequenceNumber: number;
  }> {
    const extracted = extractFirstNameForId(fullName);
    if (!extracted.valid) {
      throw new Error(extracted.reason || 'Valid alphabetic first name is required to generate Player ID.');
    }

    const sequenceNumber = await this.getNextSequenceNumber(db, options);
    const gioId = formatPlayerId(extracted.firstName, sequenceNumber);
    const normalizedGioId = normalizeGioId(gioId);

    return {
      gioId,
      normalizedGioId,
      firstName: extracted.firstName,
      sequenceNumber,
    };
  }
}

export const playerIdService = new PlayerIdService();
