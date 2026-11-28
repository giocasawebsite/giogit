import { ContactSettings } from '../types';
import { adminAuthService } from './adminAuthService';
import { buildApiUrl } from './apiConfig';
import { DEFAULT_WHATSAPP_NUMBER, DEFAULT_DISPLAY_PHONE } from '../utils/phone';

export const DEFAULT_CONTACT_SETTINGS: ContactSettings = {
  brandName: 'GioCasa',
  whatsappNumber: DEFAULT_WHATSAPP_NUMBER,
  phone: DEFAULT_DISPLAY_PHONE,
  displayPhone: DEFAULT_DISPLAY_PHONE,
  email: 'ciao@giocasa.in',
  addressLine1: 'Civil Lines / Main Hub',
  addressLine2: 'Ayodhya, Uttar Pradesh 224001',
  landmark: 'Near City Center',
  city: 'Ayodhya',
  state: 'Uttar Pradesh',
  country: 'India',
  pincode: '224001',
  googleMapsUrl: 'https://www.google.com/maps/place/GioCasa/@26.7855826,82.137547,17z/data=!3m1!4b1!4m6!3m5!1s0x399a07adf7b3c24f:0x8bea469861706a3d!8m2!3d26.7855778!4d82.1401219!16s%2Fg%2F11zgr_h13g?entry=ttu&g_ep=EgoyMDI2MTExMC4wIKXMDSoASAFQAw%3D%3D',
  instagramHandle: '@giocasa.ayodhya',
  instagramUrl: 'https://www.instagram.com/giocasacafe/',
};

class ContactApiClient {
  private getHeaders(passcode?: string): HeadersInit {
    const token = (passcode && passcode.trim()) || adminAuthService.getToken() || '';

    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      Accept: 'application/json',
    };

    if (token) {
      headers['x-admin-passcode'] = token;
      headers['x-admin-token'] = token;
      headers['Authorization'] = `Bearer ${token}`;
    }
    return headers;
  }

  /**
   * Fetch public contact settings (cached, no auth required).
   */
  async getSettings(): Promise<ContactSettings> {
    try {
      const baseUrl = buildApiUrl('/contact/settings');
      const url = `${baseUrl}?_t=${Date.now()}`;
      const res = await fetch(url, {
        headers: {
          Accept: 'application/json',
          'Cache-Control': 'no-cache',
        },
        cache: 'no-store',
      });

      if (!res.ok) {
        throw new Error(`Failed to fetch contact settings: ${res.statusText}`);
      }

      const json = await res.json();
      if (json.success && json.data) {
        return { ...DEFAULT_CONTACT_SETTINGS, ...json.data };
      }
      return DEFAULT_CONTACT_SETTINGS;
    } catch (err) {
      console.warn('Using default contact settings fallback:', err);
      return DEFAULT_CONTACT_SETTINGS;
    }
  }

  /**
   * Fetch admin contact settings (protected).
   */
  async getAdminSettings(passcode?: string): Promise<ContactSettings> {
    const baseUrl = buildApiUrl('/admin/contact-settings');
    const url = `${baseUrl}?_t=${Date.now()}`;
    const res = await fetch(url, {
      headers: {
        ...this.getHeaders(passcode),
        'Cache-Control': 'no-cache',
      },
      cache: 'no-store',
    });

    const json = await res.json();
    if (!res.ok || !json.success) {
      throw new Error(json.error || 'Failed to fetch admin contact settings.');
    }
    return { ...DEFAULT_CONTACT_SETTINGS, ...json.data };
  }

  /**
   * Update contact settings in MongoDB & local persistence (protected).
   */
  async updateSettings(passcode: string | undefined, settings: Partial<ContactSettings>): Promise<ContactSettings> {
    const url = buildApiUrl('/admin/contact-settings');
    const res = await fetch(url, {
      method: 'PUT',
      headers: this.getHeaders(passcode),
      body: JSON.stringify(settings),
    });

    const json = await res.json();
    if (!res.ok || !json.success) {
      throw new Error(json.error || 'Failed to save contact settings.');
    }
    return json.data;
  }
}

export const contactApi = new ContactApiClient();
