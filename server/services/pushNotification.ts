import webpush from 'web-push';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { config } from '../config';
import { dbService } from '../db';
import { AdminNotificationRecord, Booking, DiningReservation, EventReservation, PushNotificationPayload } from '../types';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DATA_DIR = path.resolve(__dirname, '../data');
const VAPID_FILE = path.join(DATA_DIR, 'vapid_keys.json');

class PushNotificationService {
  private publicKey: string = '';
  private privateKey: string = '';
  private subject: string = '';
  private isConfigured: boolean = false;

  constructor() {
    this.subject = config.vapidSubject || 'mailto:admin@giocasa.com';
    this.initVapidSync();
  }

  private initVapidSync() {
    try {
      this.subject = config.vapidSubject || 'mailto:admin@giocasa.com';

      // 1. Check if configured in environment variables (Render / production)
      if (config.vapidPublicKey && config.vapidPrivateKey) {
        this.publicKey = config.vapidPublicKey.trim();
        this.privateKey = config.vapidPrivateKey.trim();
        this.isConfigured = true;
      } else {
        // 2. Fall back to local persistent file or generate stable keys
        if (!fs.existsSync(DATA_DIR)) {
          fs.mkdirSync(DATA_DIR, { recursive: true });
        }

        if (fs.existsSync(VAPID_FILE)) {
          try {
            const raw = fs.readFileSync(VAPID_FILE, 'utf-8');
            const parsed = JSON.parse(raw);
            if (parsed.publicKey && parsed.privateKey) {
              this.publicKey = parsed.publicKey;
              this.privateKey = parsed.privateKey;
              this.isConfigured = true;
            }
          } catch (readErr) {
            console.warn('[Push Service] Could not parse existing vapid_keys.json, generating new keys.');
          }
        }

        if (!this.isConfigured) {
          const keys = webpush.generateVAPIDKeys();
          this.publicKey = keys.publicKey;
          this.privateKey = keys.privateKey;
          fs.writeFileSync(VAPID_FILE, JSON.stringify(keys, null, 2), 'utf-8');
          this.isConfigured = true;
          console.log('\n======================================================');
          console.log('🔑 [Push Service] Generated persistent VAPID keys:');
          console.log(`VAPID_PUBLIC_KEY:  ${this.publicKey}`);
          console.log(`VAPID_PRIVATE_KEY: ${this.privateKey}`);
          console.log(`VAPID_SUBJECT:     ${this.subject}`);
          console.log('======================================================\n');
        }
      }

      webpush.setVapidDetails(this.subject, this.publicKey, this.privateKey);
      console.log(`📡 [Push Service] Web Push initialized with VAPID subject: ${this.subject}`);
    } catch (err: any) {
      console.error('[Push Service] Failed to initialize Web Push VAPID keys synchronously:', err?.message || err);
    }
  }

  public async ensureInitialized(): Promise<void> {
    try {
      this.subject = config.vapidSubject || 'mailto:admin@giocasa.com';

      // 1. Check if configured in environment variables (Render / production)
      if (config.vapidPublicKey && config.vapidPrivateKey) {
        this.publicKey = config.vapidPublicKey.trim();
        this.privateKey = config.vapidPrivateKey.trim();
        this.isConfigured = true;
        webpush.setVapidDetails(this.subject, this.publicKey, this.privateKey);
        await dbService.saveVapidKeys({ publicKey: this.publicKey, privateKey: this.privateKey }).catch(() => {});
        return;
      }

      // 2. Check MongoDB for persistent keys
      const mongoKeys = await dbService.getVapidKeys();
      if (mongoKeys && mongoKeys.publicKey && mongoKeys.privateKey) {
        this.publicKey = mongoKeys.publicKey.trim();
        this.privateKey = mongoKeys.privateKey.trim();
        this.isConfigured = true;
        webpush.setVapidDetails(this.subject, this.publicKey, this.privateKey);
        return;
      }

      // 3. Fall back to current in-memory / file keys and sync to MongoDB
      if (this.publicKey && this.privateKey) {
        await dbService.saveVapidKeys({ publicKey: this.publicKey, privateKey: this.privateKey }).catch(() => {});
        return;
      }

      // 4. Generate new keys and persist to both MongoDB and file
      const keys = webpush.generateVAPIDKeys();
      this.publicKey = keys.publicKey;
      this.privateKey = keys.privateKey;
      this.isConfigured = true;
      webpush.setVapidDetails(this.subject, this.publicKey, this.privateKey);
      await dbService.saveVapidKeys(keys).catch(() => {});
      try {
        if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
        fs.writeFileSync(VAPID_FILE, JSON.stringify(keys, null, 2), 'utf-8');
      } catch {}
    } catch (err: any) {
      console.error('[Push Service] ensureInitialized error:', err?.message || err);
    }
  }

  public async getVapidPublicKey(): Promise<string> {
    await this.ensureInitialized();
    return this.publicKey;
  }

  public async sendPushNotificationToAll(payload: PushNotificationPayload): Promise<{
    sent: number;
    failed: number;
    removed: number;
  }> {
    await this.ensureInitialized();
    if (!this.isConfigured || !this.publicKey || !this.privateKey) {
      console.warn('[Push Service] Cannot send notification: VAPID keys not configured.');
      return { sent: 0, failed: 0, removed: 0 };
    }

    const subscriptions = await dbService.getPushSubscriptions();
    if (subscriptions.length === 0) {
      console.log('[Push Service] No registered admin push devices to notify.');
      return { sent: 0, failed: 0, removed: 0 };
    }

    let sent = 0;
    let failed = 0;
    let removed = 0;

    const payloadString = JSON.stringify({
      title: payload.title,
      body: payload.body,
      icon: payload.icon || '/assets/giocasa_logo_192.png',
      badge: payload.badge || '/assets/giocasa_logo_64.png',
      tag: payload.tag || `giocasa-${Date.now()}`,
      data: payload.data || {},
    });

    await Promise.allSettled(
      subscriptions.map(async (sub) => {
        try {
          await webpush.sendNotification(
            {
              endpoint: sub.endpoint,
              keys: sub.keys,
            },
            payloadString,
            {
              TTL: 60 * 60 * 24, // 24 hours TTL
              urgency: 'high',
            }
          );
          sent++;
          await dbService.touchPushSubscription(sub.endpoint);
        } catch (err: any) {
          failed++;
          const statusCode = err?.statusCode;
          // HTTP 404 Not Found or HTTP 410 Gone indicates expired / revoked push subscription
          if (statusCode === 404 || statusCode === 410) {
            console.log(`[Push Service] Removing expired subscription (${statusCode}): ${sub.endpoint.slice(0, 45)}...`);
            await dbService.deletePushSubscriptionByEndpoint(sub.endpoint);
            removed++;
          } else {
            console.warn(`[Push Service] Delivery failed to ${sub.deviceName || 'device'}:`, err?.message || err);
          }
        }
      })
    );

    console.log(`🔔 [Push Service] Broadcast complete: ${sent} sent, ${failed} failed, ${removed} removed.`);
    return { sent, failed, removed };
  }

  // EVENT DISPATCHERS

  private formatDuration(minutes?: number): string {
    if (!minutes || minutes <= 0) return '60 mins';
    const hrs = Math.floor(minutes / 60);
    const mins = minutes % 60;
    if (hrs > 0 && mins > 0) return `${hrs} hr ${mins} mins`;
    if (hrs > 0) return `${hrs} ${hrs === 1 ? 'hr' : 'hrs'}`;
    return `${mins} mins`;
  }

  public async notifyNewBooking(booking: Booking): Promise<void> {
    // Recurring occurrences generated internally or by scheduler use consolidated schedule notifications
    if (booking.isRecurring || booking.recurringScheduleId) {
      return;
    }
    const timeFormatted = booking.endTime ? `${booking.startTime} – ${booking.endTime}` : (booking.startTime || 'Time Scheduled');
    const resourceName = booking.resourceName || 'Gaming Station';
    const durationText = this.formatDuration(booking.durationMinutes);
    const bodyLines = [
      `Customer: ${booking.customerName}`,
      `Equipment: ${resourceName}`,
      `Date: ${booking.date}`,
      `Time: ${timeFormatted}`,
      `Duration: ${durationText}`,
      `Total: ₹${booking.totalAmount}`,
      `Booking ID: #${booking.id}`,
    ];

    await this.sendPushNotificationToAll({
      title: 'GioCasa — New Gaming Booking',
      body: bodyLines.join('\n'),
      tag: `booking-${booking.id}`,
      data: {
        url: `/#/admin?adminTab=stations&bookingId=${encodeURIComponent(booking.id)}`,
        type: 'booking',
        bookingId: booking.id,
        reference: booking.id,
        timestamp: Date.now(),
      },
    });

    // Also persist in-app admin notification to MongoDB/disk
    try {
      await dbService.createAdminNotification({
        id: `notif-bk-${booking.id}`,
        type: 'booking',
        referenceId: booking.id,
        title: 'GioCasa — New Gaming Booking',
        customerName: booking.customerName,
        details: resourceName,
        date: booking.date,
        time: timeFormatted,
        duration: durationText,
        amount: booking.totalAmount || 0,
        status: booking.status ? booking.status.charAt(0).toUpperCase() + booking.status.slice(1) : 'Confirmed',
        isRead: false,
        createdAt: booking.createdAt || new Date().toISOString(),
      });
    } catch (e) {
      console.warn('Failed to save in-app admin notification:', e);
    }
  }

  public async notifyNewDiningReservation(reservation: DiningReservation): Promise<void> {
    const ref = reservation.referenceCode || reservation.reference || reservation.id;
    const specialRequests = (reservation.specialRequests || '').trim();
    const guestCount = reservation.guests || 1;
    const bodyLines = [
      `Customer: ${reservation.customerName}`,
      `Guests: ${guestCount} ${guestCount === 1 ? 'Guest' : 'Guests'}`,
      `Date & Time: ${reservation.date} at ${reservation.time}`,
    ];
    if (specialRequests) {
      bodyLines.push(`Special Request: ${specialRequests}`);
    }
    bodyLines.push(`Reservation ID: #${ref}`);

    await this.sendPushNotificationToAll({
      title: 'GioCasa — New Dining Reservation',
      body: bodyLines.join('\n'),
      tag: `dining-${ref}`,
      data: {
        url: `/#/admin/reservations?type=dining&ref=${encodeURIComponent(ref)}`,
        type: 'dining',
        reference: ref,
        timestamp: Date.now(),
      },
    });

    // Also persist in-app admin notification to MongoDB/disk
    try {
      await dbService.createAdminNotification({
        id: `notif-dr-${ref}`,
        type: 'dining',
        referenceId: ref,
        title: 'GioCasa — New Dining Reservation',
        customerName: reservation.customerName,
        details: `${guestCount} Guests • ${reservation.tablePreference || 'Indoor Dining'}`,
        date: reservation.date,
        time: reservation.time,
        status: reservation.status ? reservation.status.charAt(0).toUpperCase() + reservation.status.slice(1) : 'Pending',
        isRead: false,
        createdAt: reservation.createdAt || new Date().toISOString(),
      });
    } catch (e) {
      console.warn('Failed to save in-app admin notification:', e);
    }
  }

  public async notifyNewEventReservation(reservation: EventReservation): Promise<void> {
    const ref = reservation.referenceCode || reservation.reference || reservation.id;
    const eventType = reservation.eventType
      ? reservation.eventType.charAt(0).toUpperCase() + reservation.eventType.slice(1)
      : 'Special Celebration';
    const guestCount = reservation.expectedGuests || (reservation as any).guests || 1;
    const bodyLines = [
      `Customer: ${reservation.customerName}`,
      `Event Type: ${eventType}`,
      `Date & Time: ${reservation.date} at ${reservation.time}`,
      `Guests: ${guestCount} Guests`,
      `Event ID: #${ref}`,
    ];

    await this.sendPushNotificationToAll({
      title: 'GioCasa — New Event Enquiry',
      body: bodyLines.join('\n'),
      tag: `event-${ref}`,
      data: {
        url: `/#/admin/reservations?type=events&ref=${encodeURIComponent(ref)}`,
        type: 'event',
        reference: ref,
        timestamp: Date.now(),
      },
    });

    // Also persist in-app admin notification to MongoDB/disk
    try {
      await dbService.createAdminNotification({
        id: `notif-ev-${ref}`,
        type: 'event',
        referenceId: ref,
        title: 'GioCasa — New Event Enquiry',
        customerName: reservation.customerName,
        details: `${eventType} • ${guestCount} Guests`,
        date: reservation.date,
        time: reservation.time,
        status: reservation.status ? reservation.status.charAt(0).toUpperCase() + reservation.status.slice(1) : 'Pending',
        isRead: false,
        createdAt: reservation.createdAt || new Date().toISOString(),
      });
    } catch (e) {
      console.warn('Failed to save in-app admin notification:', e);
    }
  }

  public async notifyNewTournamentRegistration(registration: any, tournament: any): Promise<void> {
    const ref = registration.registrationReference || registration.id;
    const title = tournament?.title || 'Tournament';
    const tourId = tournament?.id || tournament?.slug || 'all';
    const playerId = registration.inGameId || registration.gioId || registration.playerId || 'N/A';
    const bodyLines = [
      `Player: ${registration.participantName}`,
      `Player ID: ${playerId}`,
      `Tournament: ${title}`,
      `Registration ID: #${ref}`,
    ];

    await this.sendPushNotificationToAll({
      title: 'GioCasa — New Tournament Registration',
      body: bodyLines.join('\n'),
      tag: `tournament-${registration.id || ref}`,
      data: {
        url: `/#/admin/tournaments/${encodeURIComponent(tourId)}/registrations?ref=${encodeURIComponent(ref)}`,
        type: 'tournament',
        reference: ref,
        tournamentId: tourId,
        timestamp: Date.now(),
      },
    });

    // Also persist in-app admin notification to MongoDB/disk
    try {
      await dbService.createAdminNotification({
        id: `notif-tr-${ref}`,
        type: 'tournament',
        referenceId: ref,
        title: 'GioCasa — New Tournament Registration',
        customerName: registration.participantName || registration.playerName || 'Player',
        details: `${title} (Gamer ID: ${playerId})`,
        date: tournament?.startDate || new Date().toISOString().slice(0, 10),
        time: tournament?.startTime || '12:00',
        status: 'Registered',
        isRead: false,
        createdAt: registration.registeredAt || new Date().toISOString(),
      });
    } catch (e) {
      console.warn('Failed to save in-app admin notification:', e);
    }
  }

  public async notifyRecurringScheduleEvent(params: {
    referenceId: string;
    scheduleId: string;
    title: string;
    customerName: string;
    details: string;
    date: string;
    time: string;
    amount?: number;
    status: string;
    notificationKind: AdminNotificationRecord['notificationKind'];
    occurrenceCount?: number;
    dateRange?: string;
    scheduleSummary?: string;
    actionUrl?: string;
  }): Promise<void> {
    const actionUrl = params.actionUrl || `/#/admin?adminTab=recurring&scheduleId=${encodeURIComponent(params.scheduleId)}`;
    await this.sendPushNotificationToAll({
      title: params.title,
      body: params.details,
      tag: params.referenceId,
      data: {
        url: actionUrl,
        type: 'recurring',
        reference: params.referenceId,
        scheduleId: params.scheduleId,
        timestamp: Date.now(),
      },
    });
  }

  public async sendTestNotification(deviceName?: string): Promise<{ sent: number; failed: number; removed: number }> {
    return await this.sendPushNotificationToAll({
      title: 'GioCasa — Operations Push Active',
      body: `Status: Connected\nDevice: ${deviceName || 'Admin Device'}\nAlerts: Gaming, Dining, Events & Tournaments active.\nSystem: Ready`,
      tag: `test-alert-${Date.now()}`,
      data: {
        url: '/#/admin',
        type: 'test',
        timestamp: Date.now(),
      },
    });
  }
}

export const pushNotificationService = new PushNotificationService();
