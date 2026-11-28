import assert from 'node:assert';
import http from 'node:http';
import crypto from 'node:crypto';
import app from '../server/index';
import { dbService } from '../server/db';
import {
  createAdminSession,
  validateAdminSession,
  validateAdminRefreshToken,
  REFRESH_TOKEN_TTL_MS,
} from '../server/middleware/security';

console.log('========================================================================');
console.log('🔐 GIOCASA ADMIN PERSISTENT 30-DAY SESSION & AUTH TEST SUITE');
console.log('========================================================================\n');

async function runPersistentAuthTestSuite() {
  await dbService.init();

  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, resolve));
  const port = (server.address() as any).port;
  const baseUrl = `http://127.0.0.1:${port}`;
  const adminPasscode = 'GIOCASA2026';

  try {
    // -------------------------------------------------------------------------
    // TEST 1: 30-Day TTL Constant Verification
    // -------------------------------------------------------------------------
    console.log('📌 Test 1: Session Duration & Token Lifetime Constants');
    const expected30DaysMs = 30 * 24 * 60 * 60 * 1000;
    assert.strictEqual(
      REFRESH_TOKEN_TTL_MS,
      expected30DaysMs,
      `REFRESH_TOKEN_TTL_MS must equal exactly 30 days (${expected30DaysMs} ms)`
    );
    console.log(`  ✅ PASS: REFRESH_TOKEN_TTL_MS is set to exactly 30 days (${REFRESH_TOKEN_TTL_MS} ms)`);

    // -------------------------------------------------------------------------
    // TEST 2: Admin Login, Token Generation & HttpOnly Cookie Issuance
    // -------------------------------------------------------------------------
    console.log('\n📌 Test 2: Admin Login & HttpOnly 30-Day Cookie Delivery');
    const loginRes = await fetch(`${baseUrl}/api/admin/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ passcode: adminPasscode }),
    });

    assert.strictEqual(loginRes.status, 200, 'Login status should be 200');
    const loginJson = await loginRes.json();
    assert.strictEqual(loginJson.success, true, 'Login response must be success');
    assert(loginJson.data?.token?.startsWith('gio_sec_'), 'Access token must start with gio_sec_');
    assert(loginJson.data?.refreshToken?.startsWith('gio_ref_'), 'Refresh token must start with gio_ref_');
    assert(loginJson.data?.expiresAt, 'ExpiresAt must be present');

    // Check Set-Cookie header
    const rawSetCookie = loginRes.headers.get('set-cookie');
    assert(rawSetCookie, 'Set-Cookie header must be sent on admin login');
    assert(rawSetCookie.includes('gio_admin_refresh='), 'Set-Cookie must contain gio_admin_refresh');
    assert(rawSetCookie.includes('HttpOnly'), 'Cookie must have HttpOnly attribute');
    assert(rawSetCookie.includes('Path=/api/admin'), 'Cookie Path must be /api/admin');
    assert(rawSetCookie.includes('SameSite=None'), 'Cookie must have SameSite=None for cross-origin Netlify <-> Render');
    console.log('  ✅ PASS: Login returned valid access token, 30-day refresh token, and HttpOnly secure cookie');

    const accessToken1 = loginJson.data.token;
    const refreshToken1 = loginJson.data.refreshToken;
    const cookieHeader1 = `gio_admin_refresh=${encodeURIComponent(refreshToken1)}`;

    // -------------------------------------------------------------------------
    // TEST 3: Access Protected Admin Endpoint with Access Token
    // -------------------------------------------------------------------------
    console.log('\n📌 Test 3: Authenticated Admin Route Access');
    const overviewRes = await fetch(`${baseUrl}/api/admin/overview`, {
      headers: {
        Authorization: `Bearer ${accessToken1}`,
      },
    });
    assert.strictEqual(overviewRes.status, 200, 'Protected endpoint must return 200 with valid access token');
    const overviewJson = await overviewRes.json();
    assert(overviewJson.data?.metrics, 'Overview metrics must be returned');
    console.log('  ✅ PASS: Protected admin API accessible with Bearer access token');

    // -------------------------------------------------------------------------
    // TEST 4: Reopening Browser / PWA / Device Restart Simulation (GET /session)
    // When the browser is closed and reopened, access token is restored or auto-refreshed via cookie
    // -------------------------------------------------------------------------
    console.log('\n📌 Test 4: App Reopening / PWA Startup Session Restoration');
    // Scenario 4A: Active access token provided
    const sessionCheckActive = await fetch(`${baseUrl}/api/admin/session`, {
      headers: { Authorization: `Bearer ${accessToken1}` },
    });
    assert.strictEqual(sessionCheckActive.status, 200);
    const sessionActiveJson = await sessionCheckActive.json();
    assert.strictEqual(sessionActiveJson.active, true, 'Active session check should succeed');
    console.log('  ✅ PASS: Fast session check succeeds when access token is present');

    // Scenario 4B: Reopen browser without access token in memory, only HttpOnly cookie or refresh header
    const sessionCheckReopen = await fetch(`${baseUrl}/api/admin/session`, {
      headers: {
        Cookie: cookieHeader1,
      },
    });
    assert.strictEqual(sessionCheckReopen.status, 200, 'GET /session with cookie must restore session');
    const sessionReopenJson = await sessionCheckReopen.json();
    assert.strictEqual(sessionReopenJson.refreshed, true, 'Session should be refreshed on cold reopen');
    assert(sessionReopenJson.data?.token?.startsWith('gio_sec_'), 'Fresh access token returned');
    assert(sessionReopenJson.data?.refreshToken?.startsWith('gio_ref_'), 'Rotated refresh token returned');

    const accessToken2 = sessionReopenJson.data.token;
    const refreshToken2 = sessionReopenJson.data.refreshToken;
    const cookieHeader2 = `gio_admin_refresh=${encodeURIComponent(refreshToken2)}`;
    console.log('  ✅ PASS: Cold app startup automatically restored session via persistent 30-day credential');

    // -------------------------------------------------------------------------
    // TEST 5: Refresh Token Rotation & Single-Use Security
    // Re-using the already rotated refreshToken1 must be rejected!
    // -------------------------------------------------------------------------
    console.log('\n📌 Test 5: Refresh Token Rotation (Old Token Revoked)');
    const replayRes = await fetch(`${baseUrl}/api/admin/refresh`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ refreshToken: refreshToken1 }),
    });
    assert.strictEqual(replayRes.status, 401, 'Replaying rotated refresh token must return 401');
    const replayJson = await replayRes.json();
    assert.strictEqual(replayJson.code, 'SESSION_REVOKED');
    console.log('  ✅ PASS: Replay of used refresh token safely blocked with SESSION_REVOKED');

    // -------------------------------------------------------------------------
    // TEST 6: Session Refresh via POST /refresh (Body and Header fallbacks)
    // -------------------------------------------------------------------------
    console.log('\n📌 Test 6: POST /api/admin/refresh with Token Rotation');
    const refreshRes = await fetch(`${baseUrl}/api/admin/refresh`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-admin-refresh-token': refreshToken2,
      },
      body: JSON.stringify({ refreshToken: refreshToken2 }),
    });
    assert.strictEqual(refreshRes.status, 200, 'POST /refresh should return 200');
    const refreshJson = await refreshRes.json();
    assert.strictEqual(refreshJson.success, true);
    assert(refreshJson.data?.token?.startsWith('gio_sec_'));
    assert(refreshJson.data?.refreshToken?.startsWith('gio_ref_'));

    const accessToken3 = refreshJson.data.token;
    const refreshToken3 = refreshJson.data.refreshToken;
    console.log('  ✅ PASS: Refresh token rotated successfully to fresh 30-day token');

    // -------------------------------------------------------------------------
    // TEST 7: Single-Device Logout (Invalidates tokens and clears cookie)
    // -------------------------------------------------------------------------
    console.log('\n📌 Test 7: Explicit Admin Logout & Cookie Clear');
    const logoutRes = await fetch(`${baseUrl}/api/admin/logout`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${accessToken3}`,
        'x-admin-refresh-token': refreshToken3,
      },
      body: JSON.stringify({ token: accessToken3, refreshToken: refreshToken3 }),
    });
    assert.strictEqual(logoutRes.status, 200);
    const logoutCookie = logoutRes.headers.get('set-cookie');
    assert(logoutCookie && logoutCookie.includes('Max-Age=0'), 'Set-Cookie on logout must have Max-Age=0');

    // Verify revoked tokens can no longer be used
    const afterLogoutOverview = await fetch(`${baseUrl}/api/admin/overview`, {
      headers: { Authorization: `Bearer ${accessToken3}` },
    });
    assert.strictEqual(afterLogoutOverview.status, 401, 'Logged out access token must return 401');

    const afterLogoutRefresh = await fetch(`${baseUrl}/api/admin/refresh`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ refreshToken: refreshToken3 }),
    });
    assert.strictEqual(afterLogoutRefresh.status, 401, 'Logged out refresh token must return 401');
    console.log('  ✅ PASS: Logout successfully cleared cookie and revoked both access and refresh tokens');

    // -------------------------------------------------------------------------
    // TEST 8: Global Revocation on Password Change
    // Changing the password increments sessionVersion in DB.
    // Every previously active device is immediately invalidated!
    // -------------------------------------------------------------------------
    console.log('\n📌 Test 8: Global Session Invalidation on Password Change');
    // Login to get a fresh session
    const freshLogin = await fetch(`${baseUrl}/api/admin/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ passcode: adminPasscode }),
    });
    const freshJson = await freshLogin.json();
    const oldDeviceAccessToken = freshJson.data.token;
    const oldDeviceRefreshToken = freshJson.data.refreshToken;

    // Verify old device works before password change
    const preChangeCheck = await fetch(`${baseUrl}/api/admin/overview`, {
      headers: { Authorization: `Bearer ${oldDeviceAccessToken}` },
    });
    assert.strictEqual(preChangeCheck.status, 200);

    // Change passcode to temporary passcode
    const tempPasscode = 'GIOCASA_TEMP_2027';
    const changeRes = await fetch(`${baseUrl}/api/admin/change-passcode`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${oldDeviceAccessToken}`,
      },
      body: JSON.stringify({
        currentPasscode: adminPasscode,
        newPasscode: tempPasscode,
      }),
    });
    assert.strictEqual(changeRes.status, 200);
    const changeJson = await changeRes.json();
    const changerNewToken = changeJson.data.token;

    // Verify that old device's access token is NOW REJECTED (sessionVersion incremented)
    const postChangeOldAccess = await fetch(`${baseUrl}/api/admin/overview`, {
      headers: { Authorization: `Bearer ${oldDeviceAccessToken}` },
    });
    assert.strictEqual(postChangeOldAccess.status, 401, 'Old device access token must be rejected after password change');

    // Verify that old device's refresh token is ALSO REJECTED
    const postChangeOldRefresh = await fetch(`${baseUrl}/api/admin/refresh`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ refreshToken: oldDeviceRefreshToken }),
    });
    assert.strictEqual(postChangeOldRefresh.status, 401, 'Old device refresh token must be rejected after password change');

    // Verify that the changer's new token works
    const postChangeNewAccess = await fetch(`${baseUrl}/api/admin/overview`, {
      headers: { Authorization: `Bearer ${changerNewToken}` },
    });
    assert.strictEqual(postChangeNewAccess.status, 200, 'Changer fresh token must work');

    // Revert password back to original adminPasscode
    const revertRes = await fetch(`${baseUrl}/api/admin/change-passcode`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${changerNewToken}`,
      },
      body: JSON.stringify({
        currentPasscode: tempPasscode,
        newPasscode: adminPasscode,
      }),
    });
    assert.strictEqual(revertRes.status, 200);
    console.log('  ✅ PASS: Password change globally revoked all previous sessions across all devices, and password successfully reverted');

    console.log('\n========================================================================');
    console.log('🎉 ALL PERSISTENT 30-DAY SESSION & AUTH TESTS PASSED (100%)!');
    console.log('========================================================================');
    process.exit(0);
  } finally {
    server.close();
  }
}

runPersistentAuthTestSuite().catch((err) => {
  console.error('\n❌ TEST SUITE FAILED:', err);
  process.exit(1);
});
