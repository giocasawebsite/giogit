import { dbService } from '../db';

class RecurringBookingService {
  private timer: NodeJS.Timeout | null = null;
  private isRunning = false;

  /**
   * Initializes recurring booking generator.
   * Runs once on startup and sets up hourly interval to maintain 14-day rolling window.
   */
  startScheduler(intervalMs = 60 * 60 * 1000): void {
    if (this.timer) {
      clearInterval(this.timer);
    }

    // Run initial generation shortly after server boot
    setTimeout(() => {
      this.triggerGeneration().catch((err) => {
        console.warn('Initial recurring booking generation warning:', err);
      });
    }, 3000);

    // Schedule regular hourly runs
    this.timer = setInterval(() => {
      this.triggerGeneration().catch((err) => {
        console.warn('Scheduled recurring booking generation warning:', err);
      });
    }, intervalMs);

    console.log('⏰ [RecurringBookingService] Background recurring booking scheduler initialized (14-day window).');
  }

  stopScheduler(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  /**
   * Safe, idempotent execution of recurring bookings generation
   */
  async triggerGeneration(daysAhead = 14): Promise<{ generatedCount: number; conflictsCount: number; conflicts: any[] }> {
    if (this.isRunning) {
      console.log('⏳ [RecurringBookingService] Generation already in progress, skipping duplicate invocation.');
      return { generatedCount: 0, conflictsCount: 0, conflicts: [] };
    }

    this.isRunning = true;
    try {
      const result = await dbService.generateRecurringBookings(daysAhead);
      if (result.generatedCount > 0 || result.conflictsCount > 0) {
        console.log(
          `✅ [RecurringBookingService] Completed generation: ${result.generatedCount} new bookings created, ${result.conflictsCount} conflicts detected.`
        );
      }
      return result;
    } finally {
      this.isRunning = false;
    }
  }
}

export const recurringBookingService = new RecurringBookingService();
