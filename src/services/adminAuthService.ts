/**
 * GioCasa Admin Authentication & Persistent 30-Day Session Management
 *
 * Implements:
 * 1. Persistent 30-day admin session across browser close, PWA reopening & device restarts.
 * 2. Automatic refresh token rotation and HttpOnly cookie / local storage synchronization.
 * 3. Graceful startup session verification with zero accidental logouts.
 * 4. Deduplicated concurrent token refresh requests.
 * 5. Instant global session revocation on password change or explicit logout.
 */

const STORAGE_KEYS = {
  TOKEN: 'giocasa_admin_token',
  REFRESH_TOKEN: 'giocasa_admin_refresh_token',
  EXPIRES_AT: 'giocasa_admin_token_exp',
  LEGACY_PASSCODE: 'giocasa_admin_passcode',
} as const;

export interface AdminAuthSession {
  token: string;
  refreshToken?: string;
  expiresAt: string;
}

export interface AuthStartupCheckResult {
  isAuthenticated: boolean;
  token: string | null;
  wasRefreshed?: boolean;
}

const API_BASE = '/api';

class AdminAuthService {
  private activeRefreshPromise: Promise<AdminAuthSession> | null = null;

  /**
   * Reads current access token from sessionStorage or persistent localStorage.
   */
  getToken(): string {
    if (typeof window === 'undefined') return '';
    return (
      sessionStorage.getItem(STORAGE_KEYS.TOKEN) ||
      localStorage.getItem(STORAGE_KEYS.TOKEN) ||
      sessionStorage.getItem(STORAGE_KEYS.LEGACY_PASSCODE) ||
      localStorage.getItem(STORAGE_KEYS.LEGACY_PASSCODE) ||
      ''
    );
  }

  /**
   * Reads persistent 30-day refresh token.
   */
  getRefreshToken(): string {
    if (typeof window === 'undefined') return '';
    return (
      localStorage.getItem(STORAGE_KEYS.REFRESH_TOKEN) ||
      sessionStorage.getItem(STORAGE_KEYS.REFRESH_TOKEN) ||
      ''
    );
  }

  /**
   * Reads ISO expiry timestamp of the current access token.
   */
  getExpiresAt(): string | null {
    if (typeof window === 'undefined') return null;
    return (
      localStorage.getItem(STORAGE_KEYS.EXPIRES_AT) ||
      sessionStorage.getItem(STORAGE_KEYS.EXPIRES_AT) ||
      null
    );
  }

  /**
   * Checks whether the current access token has expired or will expire within 60 seconds.
   */
  isTokenExpired(): boolean {
    const token = this.getToken();
    if (!token) return true;

    const expiresAt = this.getExpiresAt();
    if (expiresAt) {
      const expMs = Date.parse(expiresAt);
      if (!isNaN(expMs)) {
        // Buffer of 60 seconds to avoid edge-of-expiry race conditions
        return Date.now() >= expMs - 60_000;
      }
    }

    // If it's a stateless gio_sec_ token without stored exp, decode its payload
    if (token.startsWith('gio_sec_')) {
      try {
        const inner = token.slice('gio_sec_'.length);
        const lastDot = inner.lastIndexOf('.');
        if (lastDot !== -1) {
          const payloadB64 = inner.slice(0, lastDot);
          const payload = JSON.parse(atob(payloadB64.replace(/-/g, '+').replace(/_/g, '/')));
          if (payload?.exp) {
            return Date.now() >= payload.exp - 60_000;
          }
        }
      } catch {
        // If parsing fails, don't assume expired prematurely
      }
    }

    return false;
  }

  /**
   * Persists an authenticated session in both localStorage (survives tab/app close)
   * and sessionStorage (immediate in-tab lookup).
   */
  setSession(session: AdminAuthSession): void {
    if (typeof window === 'undefined') return;

    if (session.token) {
      sessionStorage.setItem(STORAGE_KEYS.TOKEN, session.token);
      localStorage.setItem(STORAGE_KEYS.TOKEN, session.token);
    }

    if (session.refreshToken) {
      sessionStorage.setItem(STORAGE_KEYS.REFRESH_TOKEN, session.refreshToken);
      localStorage.setItem(STORAGE_KEYS.REFRESH_TOKEN, session.refreshToken);
    }

    if (session.expiresAt) {
      sessionStorage.setItem(STORAGE_KEYS.EXPIRES_AT, session.expiresAt);
      localStorage.setItem(STORAGE_KEYS.EXPIRES_AT, session.expiresAt);
    }

    // Clean up any old plaintext passcodes
    sessionStorage.removeItem(STORAGE_KEYS.LEGACY_PASSCODE);
    localStorage.removeItem(STORAGE_KEYS.LEGACY_PASSCODE);
  }

  /**
   * Clears all session tokens from storage.
   */
  clearSession(): void {
    if (typeof window === 'undefined') return;

    sessionStorage.removeItem(STORAGE_KEYS.TOKEN);
    localStorage.removeItem(STORAGE_KEYS.TOKEN);
    sessionStorage.removeItem(STORAGE_KEYS.REFRESH_TOKEN);
    localStorage.removeItem(STORAGE_KEYS.REFRESH_TOKEN);
    sessionStorage.removeItem(STORAGE_KEYS.EXPIRES_AT);
    localStorage.removeItem(STORAGE_KEYS.EXPIRES_AT);
    sessionStorage.removeItem(STORAGE_KEYS.LEGACY_PASSCODE);
    localStorage.removeItem(STORAGE_KEYS.LEGACY_PASSCODE);
  }

  /**
   * Refreshes the session using the 30-day refresh token.
   * Concurrent refresh requests are automatically deduplicated.
   */
  async refreshSession(): Promise<AdminAuthSession> {
    if (this.activeRefreshPromise) {
      return this.activeRefreshPromise;
    }

    const refreshToken = this.getRefreshToken();

    this.activeRefreshPromise = (async () => {
      try {
        const headers: Record<string, string> = {
          'Content-Type': 'application/json',
        };
        if (refreshToken) {
          headers['x-admin-refresh-token'] = refreshToken;
        }

        const res = await fetch(`${API_BASE}/admin/refresh`, {
          method: 'POST',
          headers,
          credentials: 'include', // Sends HttpOnly cookie gio_admin_refresh if present
          body: JSON.stringify({ refreshToken: refreshToken || undefined }),
        });

        const json = await res.json().catch(() => ({}));

        if (!res.ok || !json.success || !json.data?.token) {
          // If server explicitly rejected the refresh token (revoked or expired), clear session
          if (res.status === 401 || json.code === 'SESSION_REVOKED' || json.code === 'REFRESH_TOKEN_REQUIRED') {
            this.clearSession();
            if (typeof window !== 'undefined') {
              window.dispatchEvent(new CustomEvent('giocasa_admin_logged_out', { detail: { reason: 'session_expired' } }));
            }
          }
          const err: any = new Error(json.error || 'Session refresh failed');
          err.status = res.status;
          err.code = json.code;
          throw err;
        }

        const newSession: AdminAuthSession = {
          token: json.data.token,
          refreshToken: json.data.refreshToken || refreshToken,
          expiresAt: json.data.expiresAt,
        };

        this.setSession(newSession);

        if (typeof window !== 'undefined') {
          window.dispatchEvent(
            new CustomEvent('giocasa_admin_token_refreshed', { detail: { token: newSession.token } })
          );
        }

        return newSession;
      } finally {
        this.activeRefreshPromise = null;
      }
    })();

    return this.activeRefreshPromise;
  }

  /**
   * Startup Session Check:
   * Called during application startup / Admin page mount before showing any UI.
   * Never flashes login screen if a valid 30-day session or refresh token exists.
   */
  async checkAuthOnStartup(): Promise<AuthStartupCheckResult> {
    const currentToken = this.getToken();
    const currentRefreshToken = this.getRefreshToken();

    // Case 1: Active access token exists and is not expired
    if (currentToken && !this.isTokenExpired()) {
      try {
        // Quick verification ping
        const res = await fetch(`${API_BASE}/admin/session`, {
          method: 'GET',
          headers: {
            'x-admin-token': currentToken,
            Authorization: `Bearer ${currentToken}`,
            ...(currentRefreshToken ? { 'x-admin-refresh-token': currentRefreshToken } : {}),
          },
          credentials: 'include',
        });

        if (res.ok) {
          const json = await res.json().catch(() => ({}));
          if (json.refreshed && json.data?.token) {
            this.setSession({
              token: json.data.token,
              refreshToken: json.data.refreshToken || currentRefreshToken,
              expiresAt: json.data.expiresAt,
            });
            return { isAuthenticated: true, token: json.data.token, wasRefreshed: true };
          }
          return { isAuthenticated: true, token: currentToken };
        }

        // If access token was rejected with 401, proceed to refresh below
      } catch {
        // On network error during verify, if token format is valid and not expired,
        // assume optimistic valid so admin isn't kicked out during brief connectivity dips
        return { isAuthenticated: true, token: currentToken };
      }
    }

    // Case 2: Access token is expired or invalid, but persistent refresh token or cookie may exist
    if (currentRefreshToken || typeof document !== 'undefined') {
      try {
        const refreshedSession = await this.refreshSession();
        return { isAuthenticated: true, token: refreshedSession.token, wasRefreshed: true };
      } catch (err: any) {
        // Refresh failed. If status was 401, session has genuinely expired/revoked
        if (err.status === 401 || err.code === 'SESSION_REVOKED') {
          return { isAuthenticated: false, token: null };
        }
        // If network error occurred, but we have a token, do not clear
        if (currentToken) {
          return { isAuthenticated: true, token: currentToken };
        }
      }
    }

    return { isAuthenticated: false, token: null };
  }

  /**
   * Ensures an active, unexpired access token before sending an authenticated request.
   */
  async getValidAccessToken(): Promise<string> {
    const token = this.getToken();
    if (!token) {
      throw new Error('No admin token found. Please log in.');
    }

    if (this.isTokenExpired()) {
      const refreshed = await this.refreshSession();
      return refreshed.token;
    }

    return token;
  }

  /**
   * Logs in with passcode and saves the persistent session.
   */
  async login(passcode: string): Promise<AdminAuthSession> {
    const res = await fetch(`${API_BASE}/admin/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({ passcode: passcode.trim() }),
    });

    const json = await res.json().catch(() => ({}));
    if (!res.ok || !json.success || !json.data?.token) {
      throw new Error(json.error || 'Authentication failed. Please check passcode.');
    }

    const session: AdminAuthSession = {
      token: json.data.token,
      refreshToken: json.data.refreshToken,
      expiresAt: json.data.expiresAt,
    };

    this.setSession(session);
    return session;
  }

  /**
   * Logs out from current device and invalidates session tokens on server.
   */
  async logout(): Promise<void> {
    const token = this.getToken();
    const refreshToken = this.getRefreshToken();

    try {
      await fetch(`${API_BASE}/admin/logout`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}`, 'x-admin-token': token } : {}),
          ...(refreshToken ? { 'x-admin-refresh-token': refreshToken } : {}),
        },
        credentials: 'include',
        body: JSON.stringify({ token, refreshToken }),
      });
    } catch {
      // Ignore network errors on logout
    } finally {
      this.clearSession();
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('giocasa_admin_logged_out', { detail: { reason: 'user_action' } }));
      }
    }
  }
}

export const adminAuthService = new AdminAuthService();
