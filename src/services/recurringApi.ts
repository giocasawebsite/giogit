import { getApiBaseUrl } from './apiConfig';
import { adminAuthService } from './adminAuthService';
import { RecurringCustomerSchedule, RecurringScheduleStatus, Booking } from '../types';

export interface ScheduleWithBookings extends RecurringCustomerSchedule {
  linkedBookings?: Booking[];
}

export interface OccurrenceActionResult {
  success: boolean;
  alreadyCancelled?: boolean;
  message: string;
  data?: {
    booking?: Booking;
    schedule?: RecurringCustomerSchedule;
  };
}

export interface GenerationResult {
  generatedCount: number;
  conflictsCount: number;
  conflicts: any[];
}

export class RecurringApiClient {
  private get baseUrl(): string {
    return getApiBaseUrl();
  }

  private getAuthHeaders(passcode?: string): Record<string, string> {
    const token = passcode || adminAuthService.getToken() || '';
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      Accept: 'application/json',
    };
    if (token) {
      headers['x-admin-passcode'] = token;
      headers['Authorization'] = `Bearer ${token}`;
    }
    return headers;
  }

  /**
   * Get all recurring schedules, optionally filtered by status ('active' | 'paused' | 'ended')
   */
  async getRecurringSchedules(
    passcode?: string,
    status?: RecurringScheduleStatus
  ): Promise<RecurringCustomerSchedule[]> {
    const query = status ? `?status=${encodeURIComponent(status)}` : '';
    const response = await fetch(`${this.baseUrl}/admin/recurring-schedules${query}`, {
      method: 'GET',
      headers: this.getAuthHeaders(passcode),
    });

    const data = await response.json();
    if (!response.ok || !data.success) {
      throw new Error(data.error || 'Failed to fetch recurring customer schedules.');
    }
    return data.data || [];
  }

  /**
   * Get a single schedule by ID with linked bookings
   */
  async getRecurringScheduleById(
    passcode: string | undefined,
    id: string
  ): Promise<ScheduleWithBookings> {
    const response = await fetch(`${this.baseUrl}/admin/recurring-schedules/${encodeURIComponent(id)}`, {
      method: 'GET',
      headers: this.getAuthHeaders(passcode),
    });

    const data = await response.json();
    if (!response.ok || !data.success) {
      throw new Error(data.error || 'Failed to fetch recurring customer details.');
    }
    return data.data;
  }

  /**
   * Create a new recurring customer schedule
   */
  async createRecurringSchedule(
    passcode: string | undefined,
    payload: Partial<RecurringCustomerSchedule>
  ): Promise<RecurringCustomerSchedule> {
    const response = await fetch(`${this.baseUrl}/admin/recurring-schedules`, {
      method: 'POST',
      headers: this.getAuthHeaders(passcode),
      body: JSON.stringify(payload),
    });

    const data = await response.json();
    if (!response.ok || !data.success) {
      throw new Error(data.error || 'Failed to create recurring customer schedule.');
    }
    return data.data;
  }

  /**
   * Update schedule details (timing, pricing, recurrence, notes)
   */
  async updateRecurringSchedule(
    passcode: string | undefined,
    id: string,
    updates: Partial<RecurringCustomerSchedule>,
    applyToFutureBookings: boolean = true
  ): Promise<RecurringCustomerSchedule> {
    const response = await fetch(`${this.baseUrl}/admin/recurring-schedules/${encodeURIComponent(id)}`, {
      method: 'PUT',
      headers: this.getAuthHeaders(passcode),
      body: JSON.stringify({
        ...updates,
        applyToFutureBookings,
      }),
    });

    const data = await response.json();
    if (!response.ok || !data.success) {
      throw new Error(data.error || 'Failed to update recurring customer schedule.');
    }
    return data.data;
  }

  /**
   * Set status: 'active' | 'paused' | 'ended'
   */
  async setRecurringScheduleStatus(
    passcode: string | undefined,
    id: string,
    status: RecurringScheduleStatus
  ): Promise<RecurringCustomerSchedule> {
    const response = await fetch(`${this.baseUrl}/admin/recurring-schedules/${encodeURIComponent(id)}/status`, {
      method: 'PATCH',
      headers: this.getAuthHeaders(passcode),
      body: JSON.stringify({ status }),
    });

    const data = await response.json();
    if (!response.ok || !data.success) {
      throw new Error(data.error || `Failed to change schedule status to ${status}.`);
    }
    return data.data;
  }

  /**
   * Record action for an individual occurrence: 'arrived' | 'not_coming' | 'skipped' | 'cancelled' | 'released'
   */
  async recordRecurringOccurrenceAction(
    passcode: string | undefined,
    id: string,
    date: string,
    action: 'arrived' | 'not_coming' | 'skipped' | 'cancelled' | 'released',
    notes?: string
  ): Promise<OccurrenceActionResult> {
    const response = await fetch(
      `${this.baseUrl}/admin/recurring-schedules/${encodeURIComponent(id)}/occurrences/${encodeURIComponent(date)}/action`,
      {
        method: 'POST',
        headers: this.getAuthHeaders(passcode),
        body: JSON.stringify({ action, notes }),
      }
    );

    const data = await response.json();
    if (!response.ok || !data.success) {
      throw new Error(data.error || 'Failed to record action for this occurrence.');
    }
    return data;
  }

  /**
   * Delete a recurring schedule permanently and release future uncompleted slots
   */
  async deleteRecurringSchedule(
    passcode: string | undefined,
    id: string
  ): Promise<{ success: boolean; message: string }> {
    const response = await fetch(`${this.baseUrl}/admin/recurring-schedules/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      headers: this.getAuthHeaders(passcode),
    });

    const data = await response.json();
    if (!response.ok || !data.success) {
      throw new Error(data.error || 'Failed to delete recurring schedule.');
    }
    return data;
  }

  /**
   * Manually trigger recurring booking generation ahead of time
   */
  async triggerRecurringGeneration(
    passcode: string | undefined,
    daysAhead = 14
  ): Promise<GenerationResult> {
    const response = await fetch(`${this.baseUrl}/admin/recurring-schedules/generate`, {
      method: 'POST',
      headers: this.getAuthHeaders(passcode),
      body: JSON.stringify({ daysAhead }),
    });

    const data = await response.json();
    if (!response.ok || !data.success) {
      throw new Error(data.error || 'Failed to trigger recurring generation.');
    }
    return data.data;
  }
}

export const recurringApi = new RecurringApiClient();
