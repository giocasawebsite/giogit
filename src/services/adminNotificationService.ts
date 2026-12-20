/**
 * GioCasa Admin In-App Notification Manager
 * 
 * Guarantees:
 * 1. Shows notifications ONLY when a genuinely new booking/reservation is received.
 * 2. Never replays old notifications on page refresh, component remount, login, or tab switch.
 * 3. Identifies and dedupes notifications by persistent MongoDB IDs.
 * 4. Syncs across multiple open browser tabs via localStorage 'storage' events.
 * 5. Respects GioCasa branding and provides unread/read state persistence.
 */

import { bookingApi, Booking } from './bookingApi';
import { adminAuthService } from './adminAuthService';

export type AdminNotificationType = 'booking' | 'dining' | 'event' | 'tournament';

export interface AdminInAppNotification {
  id: string; // Unique notification ID
  mongoId: string; // Unique MongoDB record ID / reference (e.g. 'GC-NEWYGL', 'GDR-CAD41F')
  type: AdminNotificationType;
  title: string;
  status: string; // e.g. 'Confirmed', 'Pending', 'Active'
  customerName: string;
  details: string; // Resource name / table preference / event type
  date: string;
  time: string;
  duration?: string;
  amount?: number;
  receivedAt: number; // Unix timestamp
  isRead: boolean;
  isDismissed: boolean;
  navigationTab?: 'stations' | 'reservations' | 'tournaments' | 'recurring';
  navigationId?: string; // Target ID to highlight/open
  navigationSubTab?: string;
  recurringScheduleId?: string;
  notificationKind?: string;
  occurrenceCount?: number;
  dateRange?: string;
  scheduleSummary?: string;
  actionUrl?: string;
}

const STORAGE_KEYS = {
  SEEN_IDS: 'giocasa_admin_seen_booking_ids',
  NOTIFICATIONS: 'giocasa_admin_notifications_v2',
  INITIALIZED: 'giocasa_admin_notifications_initialized',
};

class AdminNotificationService {
  private seenIds: Set<string> = new Set();
  private notifications: AdminInAppNotification[] = [];
  private listeners: Set<() => void> = new Set();
  private isInitialized: boolean = false;

  constructor() {
    this.loadState();
    if (typeof window !== 'undefined') {
      window.addEventListener('storage', this.handleStorageEvent);
    }
  }

  private loadState() {
    if (typeof window === 'undefined') return;

    try {
      const rawSeen = localStorage.getItem(STORAGE_KEYS.SEEN_IDS);
      if (rawSeen) {
        const parsed = JSON.parse(rawSeen);
        if (Array.isArray(parsed)) {
          this.seenIds = new Set(parsed);
        }
      }

      const rawNotifs = localStorage.getItem(STORAGE_KEYS.NOTIFICATIONS);
      if (rawNotifs) {
        const parsed = JSON.parse(rawNotifs);
        if (Array.isArray(parsed)) {
          this.notifications = parsed;
        }
      }

      this.isInitialized = sessionStorage.getItem(STORAGE_KEYS.INITIALIZED) === 'true';
    } catch (err) {
      console.warn('[NotificationService] Error loading stored notification state:', err);
    }
  }

  private saveState() {
    if (typeof window === 'undefined') return;

    try {
      localStorage.setItem(STORAGE_KEYS.SEEN_IDS, JSON.stringify(Array.from(this.seenIds)));
      localStorage.setItem(STORAGE_KEYS.NOTIFICATIONS, JSON.stringify(this.notifications.slice(0, 50))); // Keep last 50
    } catch (err) {
      console.warn('[NotificationService] Error persisting notification state:', err);
    }
  }

  private handleStorageEvent = (e: StorageEvent) => {
    if (e.key === STORAGE_KEYS.NOTIFICATIONS || e.key === STORAGE_KEYS.SEEN_IDS) {
      this.loadState();
      this.notifyListeners();
    }
  };

  private notifyListeners() {
    for (const listener of this.listeners) {
      try {
        listener();
      } catch (err) {
        console.error('[NotificationService] Listener error:', err);
      }
    }
  }

  public subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  /**
   * Initializes notification state with the initial snapshot of bookings from MongoDB.
   * All bookings in this initial snapshot are marked as 'already seen' so they NEVER
   * replay as new notifications on page refresh, login, or initial load.
   */
  public initializeSnapshot(initialBookings: Booking[]): void {
    let addedCount = 0;
    for (const b of initialBookings) {
      const normalizedId = b.id.trim();
      if (!this.seenIds.has(normalizedId)) {
        this.seenIds.add(normalizedId);
        addedCount++;
      }
    }

    this.isInitialized = true;
    if (typeof sessionStorage !== 'undefined') {
      sessionStorage.setItem(STORAGE_KEYS.INITIALIZED, 'true');
    }

    if (addedCount > 0) {
      this.saveState();
    }
  }

  /**
   * Evaluates bookings from recurring live-sync / polling.
   * Detects genuinely new bookings that were NOT present in the seen set.
   * Returns an array of newly created notifications.
   */
  public processLiveBookings(liveBookings: Booking[]): AdminInAppNotification[] {
    if (!this.isInitialized || liveBookings.length === 0) {
      this.initializeSnapshot(liveBookings);
      return [];
    }

    const newNotifications: AdminInAppNotification[] = [];

    for (const b of liveBookings) {
      const normalizedId = b.id.trim();
      if (!this.seenIds.has(normalizedId)) {
        // Mark seen IMMEDIATELY in set to prevent duplicate alerts from rapid polling
        this.seenIds.add(normalizedId);

        // Do NOT create individual per-occurrence notifications/banners/chimes for recurring bookings;
        // backend consolidated recurring schedule notifications cover them directly.
        if (b.isRecurring || b.recurringScheduleId) {
          continue;
        }

        // Format duration cleanly
        const durationText = b.durationMinutes >= 60
          ? `${Math.floor(b.durationMinutes / 60)} hr${b.durationMinutes % 60 ? ` ${b.durationMinutes % 60}m` : ''}`
          : `${b.durationMinutes}m`;

        const newNotif: AdminInAppNotification = {
          id: `notif-booking-${normalizedId}-${Date.now()}`,
          mongoId: normalizedId,
          type: 'booking',
          title: 'GioCasa — New Gaming Booking',
          status: b.status ? b.status.charAt(0).toUpperCase() + b.status.slice(1) : 'Confirmed',
          customerName: b.customerName || 'Guest Player',
          details: b.resourceName || 'Gaming Station',
          date: b.date || '',
          time: b.endTime ? `${b.startTime} – ${b.endTime}` : (b.startTime || ''),
          duration: durationText,
          amount: b.totalAmount || 0,
          receivedAt: Date.now(),
          isRead: false,
          isDismissed: false,
          navigationTab: 'stations',
          navigationId: normalizedId,
        };

        newNotifications.push(newNotif);
      }
    }

    if (newNotifications.length > 0) {
      // Prepend newest notifications
      this.notifications = [...newNotifications, ...this.notifications].slice(0, 50);
      this.saveState();
      this.notifyListeners();
      this.playChime();
    }

    return newNotifications;
  }

  /**
   * Adds an external notification (e.g. from dining reservation, event enquiry, or tournament registration)
   */
  public addNotification(payload: {
    mongoId: string;
    type: AdminNotificationType;
    title: string;
    status: string;
    customerName: string;
    details: string;
    date: string;
    time: string;
    duration?: string;
    amount?: number;
    navigationTab: 'stations' | 'reservations' | 'tournaments' | 'recurring';
    navigationId: string;
    navigationSubTab?: string;
  }): AdminInAppNotification | null {
    const normalizedId = payload.mongoId.trim();
    if (this.seenIds.has(normalizedId)) {
      return null; // Already processed
    }

    this.seenIds.add(normalizedId);

    const newNotif: AdminInAppNotification = {
      id: `notif-${payload.type}-${normalizedId}-${Date.now()}`,
      mongoId: normalizedId,
      type: payload.type,
      title: payload.title,
      status: payload.status,
      customerName: payload.customerName,
      details: payload.details,
      date: payload.date,
      time: payload.time,
      duration: payload.duration,
      amount: payload.amount,
      receivedAt: Date.now(),
      isRead: false,
      isDismissed: false,
      navigationTab: payload.navigationTab,
      navigationId: payload.navigationId,
      navigationSubTab: payload.navigationSubTab,
    };

    this.notifications = [newNotif, ...this.notifications].slice(0, 50);
    this.saveState();
    this.notifyListeners();
    this.playChime();

    return newNotif;
  }

  /**
   * Plays a subtle, tasteful notification audio chime using browser Web Audio API
   * Zero external dependencies and zero network roundtrips.
   */
  private playChime() {
    if (typeof window === 'undefined') return;
    try {
      const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      if (ctx.state === 'suspended') {
        ctx.resume().catch(() => {});
      }

      // Elegant double chime (Eb5 -> G5)
      const now = ctx.currentTime;
      const osc1 = ctx.createOscillator();
      const gain1 = ctx.createGain();

      osc1.type = 'sine';
      osc1.frequency.setValueAtTime(622.25, now); // Eb5
      gain1.gain.setValueAtTime(0.08, now);
      gain1.gain.exponentialRampToValueAtTime(0.001, now + 0.35);

      osc1.connect(gain1);
      gain1.connect(ctx.destination);
      osc1.start(now);
      osc1.stop(now + 0.35);

      const osc2 = ctx.createOscillator();
      const gain2 = ctx.createGain();

      osc2.type = 'sine';
      osc2.frequency.setValueAtTime(783.99, now + 0.12); // G5
      gain2.gain.setValueAtTime(0.08, now + 0.12);
      gain2.gain.exponentialRampToValueAtTime(0.001, now + 0.55);

      osc2.connect(gain2);
      gain2.connect(ctx.destination);
      osc2.start(now + 0.12);
      osc2.stop(now + 0.55);
    } catch {
      // Audio playback blocked or unsupported by browser policy
    }
  }

  public getNotifications(): AdminInAppNotification[] {
    return [...this.notifications];
  }

  public getActiveBanners(): AdminInAppNotification[] {
    // Only return recent unread and non-dismissed notifications received in last 2 minutes
    const twoMinutesAgo = Date.now() - 2 * 60 * 1000;
    return this.notifications.filter((n) => !n.isDismissed && !n.isRead && n.receivedAt > twoMinutesAgo);
  }

  public getUnreadCount(): number {
    return this.notifications.filter((n) => !n.isRead && !n.isDismissed).length;
  }

  /**
   * Fetches latest persistent notifications from MongoDB backend and syncs them.
   * Guarantees old notifications do not replay audio chimes or popups.
   */
  public async fetchLatestNotifications(passcode?: string): Promise<AdminInAppNotification[]> {
    let token = passcode || adminAuthService.getToken();
    if (!token) return [...this.notifications];

    try {
      const data = await bookingApi.getAdminNotifications(token, 50);
      if (data && Array.isArray(data.notifications)) {
        const fetchedNotifs: AdminInAppNotification[] = data.notifications.map((record: any) => {
          const type: AdminNotificationType = record.type || 'booking';
          let navTab: 'stations' | 'reservations' | 'tournaments' | 'recurring' = 'stations';
          let navSubTab: string | undefined = undefined;

          if (record.recurringScheduleId || record.actionUrl?.includes('recurring')) {
            navTab = 'recurring';
          } else if (type === 'dining') {
            navTab = 'reservations';
            navSubTab = 'dining';
          } else if (type === 'event') {
            navTab = 'reservations';
            navSubTab = 'events';
          } else if (type === 'tournament') {
            navTab = 'tournaments';
          }

          const receivedAt = record.createdAt ? new Date(record.createdAt).getTime() : Date.now();

          return {
            id: record.id,
            mongoId: record.referenceId || record.id,
            type,
            title: record.title || 'GioCasa Notification',
            status: record.status || 'Confirmed',
            customerName: record.customerName || 'Guest',
            details: record.details || '',
            date: record.date || '',
            time: record.time || '',
            duration: record.duration,
            amount: record.amount,
            receivedAt,
            isRead: Boolean(record.isRead),
            isDismissed: false,
            navigationTab: navTab,
            navigationId: record.recurringScheduleId || record.referenceId || record.id,
            navigationSubTab: navSubTab,
            recurringScheduleId: record.recurringScheduleId,
            notificationKind: record.notificationKind,
            occurrenceCount: record.occurrenceCount,
            dateRange: record.dateRange,
            scheduleSummary: record.scheduleSummary,
            actionUrl: record.actionUrl,
          };
        });

        // Add reference IDs to seenIds so fetching historical notifications won't trigger popups
        for (const notif of fetchedNotifs) {
          if (notif.mongoId) this.seenIds.add(notif.mongoId.trim());
        }

        const seenKeys = new Set<string>();
        const merged: AdminInAppNotification[] = [];

        // Fetched persistent records from backend
        for (const f of fetchedNotifs) {
          const key = f.id || f.mongoId;
          if (!seenKeys.has(key)) {
            seenKeys.add(key);
            if (f.mongoId) seenKeys.add(f.mongoId);
            merged.push(f);
          }
        }

        // Retain recent local items if not yet present in fetched list
        for (const local of this.notifications) {
          const key = local.id || local.mongoId;
          if (!seenKeys.has(key) && (!local.mongoId || !seenKeys.has(local.mongoId))) {
            seenKeys.add(key);
            if (local.mongoId) seenKeys.add(local.mongoId);
            merged.push(local);
          }
        }

        merged.sort((a, b) => b.receivedAt - a.receivedAt);
        this.notifications = merged.slice(0, 50);
        this.saveState();
        this.notifyListeners();
      }
    } catch (err) {
      console.warn('[NotificationService] Failed to fetch latest notifications from backend:', err);
    }

    return [...this.notifications];
  }

  public markAsRead(id: string, passcode?: string): void {
    this.notifications = this.notifications.map((n) =>
      n.id === id || n.mongoId === id ? { ...n, isRead: true } : n
    );
    this.saveState();
    this.notifyListeners();

    let token = passcode || adminAuthService.getToken();
    if (token) {
      bookingApi.markAdminNotificationRead(token, id).catch(() => {});
    }
  }

  public markAllAsRead(passcode?: string): void {
    this.notifications = this.notifications.map((n) => ({ ...n, isRead: true }));
    this.saveState();
    this.notifyListeners();

    let token = passcode || adminAuthService.getToken();
    if (token) {
      bookingApi.markAllAdminNotificationsRead(token).catch(() => {});
    }
  }

  public dismissBanner(id: string): void {
    this.notifications = this.notifications.map((n) =>
      n.id === id ? { ...n, isDismissed: true } : n
    );
    this.saveState();
    this.notifyListeners();
  }

  public clearAll(passcode?: string): void {
    this.notifications = [];
    this.saveState();
    this.notifyListeners();

    let token = passcode || adminAuthService.getToken();
    if (token) {
      bookingApi.clearAdminNotifications(token).catch(() => {});
    }
  }
}

export const adminNotificationService = new AdminNotificationService();
