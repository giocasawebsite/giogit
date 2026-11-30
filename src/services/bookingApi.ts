import { GamingResource, SlotStatus, TimeSlot, Booking } from '../types';
import { adminAuthService } from './adminAuthService';
import { HappyHoursSettings, DEFAULT_HAPPY_HOURS_SETTINGS } from '../utils/pricing';
export type { GamingResource, SlotStatus, TimeSlot, Booking };
export type { HappyHoursSettings };

export interface AvailabilityData {
  resourceId: string;
  date: string;
  durationMinutes: number;
  operatingHours: { open: string; close: string };
  slots: TimeSlot[];
}

export interface CreateBookingPayload {
  customerName: string;
  phone: string;
  email?: string;
  resourceId: string;
  date: string;
  startTime: string;
  durationMinutes: number;
  numberOfPeople: number;
  notes?: string;
}

export interface AdminOverviewData {
  date: string;
  currentTime: string;
  metrics: {
    upcoming: number;
    playingNow: number;
    completed: number;
    cancelled: number;
    revenue: number;
    totalToday: number;
  };
  liveStations: {
    id: string;
    name: string;
    category: string;
    status: 'available' | 'playing' | 'reserved' | 'maintenance';
    statusLabel: string;
    reason?: string;
    currentBooking?: {
      id: string;
      customerName: string;
      phone: string;
      endTime: string;
    };
    nextBooking?: {
      id: string;
      customerName: string;
      startTime: string;
    };
  }[];
}

import { getApiBaseUrl } from './apiConfig';

const API_BASE = getApiBaseUrl();

export const bookingApi = {
  // Fetch gaming resources
  async getResources(): Promise<GamingResource[]> {
    const res = await fetch(`${API_BASE}/booking/resources`);
    const json = await res.json();
    if (!json.success) throw new Error(json.error || 'Failed to fetch resources');
    return json.data;
  },

  // Fetch slot availability for selected resource, date, and duration
  async getAvailability(resourceId: string, date: string, durationMinutes: number): Promise<AvailabilityData> {
    const res = await fetch(
      `${API_BASE}/booking/availability?resourceId=${encodeURIComponent(resourceId)}&date=${encodeURIComponent(
        date
      )}&durationMinutes=${durationMinutes}`
    );
    const json = await res.json();
    if (!json.success) throw new Error(json.error || 'Failed to fetch availability');
    return json.data;
  },

  // Create new customer booking
  async createBooking(payload: CreateBookingPayload): Promise<Booking> {
    const res = await fetch(`${API_BASE}/bookings`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const json = await res.json();
    if (!json.success) throw new Error(json.error || 'Failed to confirm booking');
    return json.data;
  },

  // Look up booking by ID or phone
  async lookupBooking(query: string): Promise<Booking[]> {
    const res = await fetch(`${API_BASE}/bookings/lookup?q=${encodeURIComponent(query)}`);
    const json = await res.json();
    if (!json.success) throw new Error(json.error || 'No booking found');
    return json.data;
  },

  // Get single booking by ID
  async getBooking(id: string): Promise<Booking> {
    const res = await fetch(`${API_BASE}/bookings/${encodeURIComponent(id)}`);
    const json = await res.json();
    if (!json.success) throw new Error(json.error || 'Booking not found');
    return json.data;
  },

  // Extend booking
  async extendBooking(id: string, additionalMinutes: number): Promise<Booking> {
    const res = await fetch(`${API_BASE}/bookings/${encodeURIComponent(id)}/extend`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ additionalMinutes }),
    });
    const json = await res.json();
    if (!json.success) throw new Error(json.error || 'Extension failed');
    return json.data;
  },

  // Cancel booking
  async cancelBooking(id: string, reason?: string): Promise<Booking> {
    const res = await fetch(`${API_BASE}/bookings/${encodeURIComponent(id)}/cancel`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ reason }),
    });
    const json = await res.json();
    if (!json.success) throw new Error(json.error || 'Cancellation failed');
    return json.data;
  },

  // Admin Authentication & Session APIs
  async adminLogin(passcode: string): Promise<{ token: string; refreshToken?: string; expiresAt: string }> {
    const session = await adminAuthService.login(passcode);
    return session;
  },

  async adminRefresh(providedRefreshToken?: string): Promise<{ token: string; refreshToken: string; expiresAt: string }> {
    if (providedRefreshToken) {
      localStorage.setItem('giocasa_admin_refresh_token', providedRefreshToken);
    }
    const session = await adminAuthService.refreshSession();
    return session as { token: string; refreshToken: string; expiresAt: string };
  },

  async adminLogout(_token?: string): Promise<void> {
    await adminAuthService.logout();
  },

  // Centralized authenticated fetch helper with auto token refresh
  async _authFetch(url: string, passcode: string, options: RequestInit = {}): Promise<Response> {
    const activePasscode = passcode || adminAuthService.getToken();
    const headers = new Headers(options.headers || {});
    if (activePasscode) {
      headers.set('x-admin-passcode', activePasscode);
      headers.set('Authorization', `Bearer ${activePasscode}`);
    }

    let res = await fetch(url, { ...options, headers, credentials: 'include' });

    // If 401 Unauthorized, attempt to refresh session token before failing
    if (res.status === 401) {
      try {
        const refreshed = await adminAuthService.refreshSession();
        const newToken = refreshed.token;

        // Retry original request with the fresh token
        headers.set('x-admin-passcode', newToken);
        headers.set('Authorization', `Bearer ${newToken}`);
        res = await fetch(url, { ...options, headers, credentials: 'include' });
        return res;
      } catch (refreshErr: any) {
        // If refresh failed due to token revocation/expiry, throw auth error
        if (refreshErr?.status === 401 || refreshErr?.code === 'SESSION_REVOKED') {
          const err: any = new Error('Unauthorized: Session expired. Please log in again.');
          err.isAuthError = true;
          err.status = 401;
          throw err;
        }
        // If it was a network error during refresh, throw original or network error
        throw refreshErr;
      }
    }

    return res;
  },

  // Admin APIs (require passcode header)
  async getAdminOverview(passcode: string): Promise<AdminOverviewData> {
    const res = await this._authFetch(`${API_BASE}/admin/overview`, passcode);
    const json = await res.json();
    if (!json.success) throw new Error(json.error || 'Failed to load admin overview');
    return json.data;
  },

  async getAdminBookings(
    passcode: string,
    filters?: { date?: string; startDate?: string; endDate?: string; resourceId?: string; status?: string; search?: string }
  ): Promise<Booking[]> {
    const params = new URLSearchParams();
    if (filters?.date) params.set('date', filters.date);
    if (filters?.startDate) params.set('startDate', filters.startDate);
    if (filters?.endDate) params.set('endDate', filters.endDate);
    if (filters?.resourceId) params.set('resourceId', filters.resourceId);
    if (filters?.status) params.set('status', filters.status);
    if (filters?.search) params.set('search', filters.search);

    const res = await this._authFetch(`${API_BASE}/admin/bookings?${params.toString()}`, passcode);
    const json = await res.json();
    if (!json.success) throw new Error(json.error || 'Failed to load bookings');
    return json.data;
  },

  async createManualBooking(passcode: string, payload: any): Promise<Booking> {
    const res = await this._authFetch(`${API_BASE}/admin/bookings`, passcode, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
    });
    const json = await res.json();
    if (!json.success) throw new Error(json.error || 'Manual booking failed');
    return json.data;
  },

  async updateAdminBooking(passcode: string, id: string, updates: Partial<Booking>): Promise<Booking> {
    const res = await this._authFetch(`${API_BASE}/admin/bookings/${encodeURIComponent(id)}`, passcode, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(updates),
    });
    const json = await res.json();
    if (!json.success) throw new Error(json.error || 'Update failed');
    return json.data;
  },

  async startSession(passcode: string, id: string): Promise<Booking> {
    const res = await this._authFetch(`${API_BASE}/admin/bookings/${encodeURIComponent(id)}/start-play`, passcode, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
    });
    const json = await res.json();
    if (!json.success) throw new Error(json.error || 'Failed to start session');
    return json.data;
  },

  async endSession(passcode: string, id: string): Promise<Booking> {
    const res = await this._authFetch(`${API_BASE}/admin/bookings/${encodeURIComponent(id)}/end-play`, passcode, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
    });
    const json = await res.json();
    if (!json.success) throw new Error(json.error || 'Failed to end session');
    return json.data;
  },

  async editBooking(passcode: string, id: string, updates: Record<string, any>): Promise<Booking> {
    const res = await this._authFetch(`${API_BASE}/admin/bookings/${encodeURIComponent(id)}`, passcode, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(updates),
    });
    const json = await res.json();
    if (!json.success) throw new Error(json.error || 'Failed to update booking');
    return json.data;
  },

  async toggleResourceMaintenance(
    passcode: string,
    id: string,
    isMaintenance: boolean,
    maintenanceReason?: string
  ): Promise<GamingResource> {
    const res = await this._authFetch(`${API_BASE}/admin/resources/${encodeURIComponent(id)}`, passcode, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ isMaintenance, maintenanceReason }),
    });
    const json = await res.json();
    if (!json.success) throw new Error(json.error || 'Failed to update resource maintenance');
    return json.data;
  },

  async changeAdminPasscode(
    currentPasscode: string,
    newPasscode: string
  ): Promise<{ success: boolean; message: string; data?: { token: string; refreshToken?: string; expiresAt: string } }> {
    const res = await fetch(`${API_BASE}/admin/change-passcode`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-admin-passcode': currentPasscode,
        Authorization: `Bearer ${currentPasscode}`,
      },
      body: JSON.stringify({ currentPasscode, newPasscode }),
    });
    const json = await res.json();
    if (!json.success) throw new Error(json.error || 'Failed to update passcode');
    if (json.data?.token) {
      adminAuthService.setSession({
        token: json.data.token,
        refreshToken: json.data.refreshToken,
        expiresAt: json.data.expiresAt,
      });
    }
    return json;
  },

  // Delete a single booking by ID
  async deleteAdminBooking(passcode: string, id: string): Promise<{ success: boolean; message: string }> {
    const res = await this._authFetch(`${API_BASE}/admin/bookings/${encodeURIComponent(id)}`, passcode, {
      method: 'DELETE',
      headers: {
        'Content-Type': 'application/json',
      },
    });
    const json = await res.json();
    if (!json.success) throw new Error(json.error || 'Failed to delete booking');
    return json;
  },

  // Delete selected bookings in batch
  async deleteAdminBookingsBatch(
    passcode: string,
    ids: string[]
  ): Promise<{ success: boolean; count: number; message: string }> {
    const res = await this._authFetch(`${API_BASE}/admin/bookings/delete-batch`, passcode, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ ids }),
    });
    const json = await res.json();
    if (!json.success) throw new Error(json.error || 'Failed to delete selected bookings');
    return json;
  },

  // Clear booking history (completed & cancelled or all)
  async clearBookingHistory(
    passcode: string,
    scope: 'completed_and_cancelled' | 'all' = 'completed_and_cancelled'
  ): Promise<{ success: boolean; count: number; message: string }> {
    const res = await this._authFetch(`${API_BASE}/admin/bookings/clear-history`, passcode, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ scope }),
    });
    const json = await res.json();
    if (!json.success) throw new Error(json.error || 'Failed to clear booking history');
    return json;
  },

  // Fetch latest persistent admin notifications
  async getAdminNotifications(
    passcode: string,
    limit: number = 50
  ): Promise<{ notifications: any[]; unreadCount: number }> {
    const res = await this._authFetch(`${API_BASE}/admin/notifications?limit=${limit}`, passcode);
    const json = await res.json();
    if (!json.success) throw new Error(json.error || 'Failed to load notifications');
    return json.data;
  },

  async markAdminNotificationRead(passcode: string, id: string): Promise<void> {
    const res = await this._authFetch(`${API_BASE}/admin/notifications/${encodeURIComponent(id)}/read`, passcode, {
      method: 'PATCH',
    });
    const json = await res.json();
    if (!json.success) throw new Error(json.error || 'Failed to mark notification read');
  },

  async markAllAdminNotificationsRead(passcode: string): Promise<void> {
    const res = await this._authFetch(`${API_BASE}/admin/notifications/mark-all-read`, passcode, {
      method: 'POST',
    });
    const json = await res.json();
    if (!json.success) throw new Error(json.error || 'Failed to mark all notifications read');
  },

  async clearAdminNotifications(passcode: string): Promise<void> {
    const res = await this._authFetch(`${API_BASE}/admin/notifications/clear`, passcode, {
      method: 'POST',
    });
    const json = await res.json();
    if (!json.success) throw new Error(json.error || 'Failed to clear notifications');
  },

  // Happy Hours API
  async getHappyHoursSettings(): Promise<HappyHoursSettings> {
    try {
      const res = await fetch(`${API_BASE}/happy-hours`);
      const json = await res.json();
      if (json.success && json.data) return json.data;
    } catch {
      // fallback
    }
    return DEFAULT_HAPPY_HOURS_SETTINGS;
  },

  async getAdminHappyHoursSettings(passcode: string): Promise<HappyHoursSettings> {
    const res = await this._authFetch(`${API_BASE}/admin/happy-hours`, passcode);
    const json = await res.json();
    if (!json.success) throw new Error(json.error || 'Failed to load Happy Hours settings');
    return json.data;
  },

  async updateAdminHappyHoursSettings(passcode: string, settings: Partial<HappyHoursSettings>): Promise<HappyHoursSettings> {
    const res = await this._authFetch(`${API_BASE}/admin/happy-hours`, passcode, {
      method: 'PUT',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(settings),
    });
    const json = await res.json();
    if (!json.success) throw new Error(json.error || 'Failed to update Happy Hours settings');
    return json.data;
  },
};
