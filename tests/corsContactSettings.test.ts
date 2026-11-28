import assert from 'assert';
import http from 'http';
import app from '../server/index';
import { dbService } from '../server/db';
import { config } from '../server/config';

const TEST_PORT = 5097;
let server: http.Server;
const BASE_URL = `http://localhost:${TEST_PORT}`;
const ADMIN_PASSCODE = config.adminPasscode || 'giocasa2025';

function request(
  method: string,
  path: string,
  options: {
    headers?: Record<string, string>;
    body?: any;
  } = {}
): Promise<{ status: number; headers: http.IncomingHttpHeaders; body: any }> {
  return new Promise((resolve, reject) => {
    const url = new URL(path, BASE_URL);
    const reqHeaders: Record<string, string> = {
      ...options.headers,
    };

    let postData: string | undefined;
    if (options.body !== undefined) {
      postData = typeof options.body === 'string' ? options.body : JSON.stringify(options.body);
      if (!reqHeaders['Content-Type']) {
        reqHeaders['Content-Type'] = 'application/json';
      }
      reqHeaders['Content-Length'] = Buffer.byteLength(postData).toString();
    }

    const req = http.request(
      url,
      {
        method,
        headers: reqHeaders,
      },
      (res) => {
        let raw = '';
        res.on('data', (chunk) => {
          raw += chunk;
        });
        res.on('end', () => {
          let parsed: any = raw;
          try {
            parsed = JSON.parse(raw);
          } catch {}
          resolve({
            status: res.statusCode || 500,
            headers: res.headers,
            body: parsed,
          });
        });
      }
    );

    req.on('error', reject);

    if (postData) {
      req.write(postData);
    }
    req.end();
  });
}

async function runTests() {
  console.log('\n======================================================');
  console.log('🧪 Starting GioCasa Production CORS & Preflight Tests');
  console.log('======================================================\n');

  let passed = 0;
  let failed = 0;

  async function test(name: string, fn: () => Promise<void>) {
    try {
      await fn();
      console.log(`  ✅ PASS: ${name}`);
      passed++;
    } catch (err: any) {
      console.error(`  ❌ FAIL: ${name}`);
      console.error(`     Error: ${err.message}`);
      failed++;
    }
  }

  // Start test server
  await new Promise<void>((resolve) => {
    server = app.listen(TEST_PORT, '0.0.0.0', async () => {
      await dbService.init();
      resolve();
    });
  });

  try {
    // 1. OPTIONS preflight to /api/contact/settings with Origin: https://giocasa.in and cache-control
    await test('OPTIONS /api/contact/settings returns 200 with Access-Control-Allow-Headers including Cache-Control', async () => {
      const res = await request('OPTIONS', '/api/contact/settings', {
        headers: {
          Origin: 'https://giocasa.in',
          'Access-Control-Request-Method': 'GET',
          'Access-Control-Request-Headers': 'cache-control',
        },
      });

      assert.strictEqual(res.status, 200, `Expected status 200, got ${res.status}`);
      assert.strictEqual(res.headers['access-control-allow-origin'], 'https://giocasa.in');
      assert.strictEqual(res.headers['access-control-allow-credentials'], 'true');

      const allowHeaders = (res.headers['access-control-allow-headers'] || '').toLowerCase();
      assert.ok(
        allowHeaders.includes('cache-control'),
        `Access-Control-Allow-Headers should include cache-control, got: "${res.headers['access-control-allow-headers']}"`
      );

      const allowMethods = (res.headers['access-control-allow-methods'] || '').toUpperCase();
      assert.ok(allowMethods.includes('GET'), 'Access-Control-Allow-Methods should include GET');
      assert.ok(allowMethods.includes('OPTIONS'), 'Access-Control-Allow-Methods should include OPTIONS');
    });

    // 2. OPTIONS preflight to /api/admin/contact-settings with all admin headers
    await test('OPTIONS /api/admin/contact-settings returns 200 and allows authorization, cache-control, content-type, x-admin-passcode, x-admin-token', async () => {
      const requestedHeaders = 'authorization,cache-control,content-type,x-admin-passcode,x-admin-token';
      const res = await request('OPTIONS', '/api/admin/contact-settings', {
        headers: {
          Origin: 'https://giocasa.in',
          'Access-Control-Request-Method': 'GET',
          'Access-Control-Request-Headers': requestedHeaders,
        },
      });

      assert.strictEqual(res.status, 200);
      assert.strictEqual(res.headers['access-control-allow-origin'], 'https://giocasa.in');
      assert.strictEqual(res.headers['access-control-allow-credentials'], 'true');

      const allowHeaders = (res.headers['access-control-allow-headers'] || '').toLowerCase();
      for (const h of requestedHeaders.split(',')) {
        assert.ok(
          allowHeaders.includes(h.toLowerCase()),
          `Access-Control-Allow-Headers should include "${h}", got: "${res.headers['access-control-allow-headers']}"`
        );
      }
    });

    // 3. Preflight with Origin: https://www.giocasa.in
    await test('OPTIONS with Origin: https://www.giocasa.in is allowed', async () => {
      const res = await request('OPTIONS', '/api/contact/settings', {
        headers: {
          Origin: 'https://www.giocasa.in',
          'Access-Control-Request-Method': 'GET',
          'Access-Control-Request-Headers': 'cache-control, accept',
        },
      });

      assert.strictEqual(res.status, 200);
      assert.strictEqual(res.headers['access-control-allow-origin'], 'https://www.giocasa.in');
      assert.strictEqual(res.headers['access-control-allow-credentials'], 'true');
    });

    // 4. Preflight with localhost development origin
    await test('OPTIONS with localhost development origin is allowed', async () => {
      const res = await request('OPTIONS', '/api/contact/settings', {
        headers: {
          Origin: 'http://localhost:5173',
          'Access-Control-Request-Method': 'GET',
        },
      });

      assert.strictEqual(res.status, 200);
      assert.strictEqual(res.headers['access-control-allow-origin'], 'http://localhost:5173');
      assert.strictEqual(res.headers['access-control-allow-credentials'], 'true');
    });

    // 5. Preflight with disallowed origin
    await test('OPTIONS with disallowed origin does NOT receive Access-Control-Allow-Origin', async () => {
      const res = await request('OPTIONS', '/api/contact/settings', {
        headers: {
          Origin: 'https://malicious-website.com',
          'Access-Control-Request-Method': 'GET',
        },
      });

      assert.strictEqual(
        res.headers['access-control-allow-origin'],
        undefined,
        'Disallowed origin must NOT receive access-control-allow-origin header'
      );
    });

    // 6. Public endpoint returns actual saved contact settings from MongoDB with CORS headers
    await test('GET /api/contact/settings returns HTTP 200 with saved contact data and CORS headers', async () => {
      const res = await request('GET', '/api/contact/settings', {
        headers: {
          Origin: 'https://giocasa.in',
          Accept: 'application/json',
        },
      });

      assert.strictEqual(res.status, 200);
      assert.strictEqual(res.headers['access-control-allow-origin'], 'https://giocasa.in');
      assert.strictEqual(res.headers['access-control-allow-credentials'], 'true');
      assert.strictEqual(res.body.success, true);
      assert.ok(res.body.data, 'Should return data object');
      assert.ok(res.body.data.whatsappNumber, 'Should return whatsappNumber');
      assert.ok(res.body.data.addressLine1, 'Should return addressLine1');
      assert.ok(res.body.data.city, 'Should return city');
    });

    // 7. Admin endpoint without auth returns 401 WITH CORS headers (not failing CORS)
    await test('GET /api/admin/contact-settings without auth returns 401 WITH CORS headers', async () => {
      const res = await request('GET', '/api/admin/contact-settings', {
        headers: {
          Origin: 'https://giocasa.in',
          Accept: 'application/json',
        },
      });

      assert.strictEqual(res.status, 401, 'Should reject unauthenticated request with 401');
      assert.strictEqual(res.headers['access-control-allow-origin'], 'https://giocasa.in', '401 response MUST include CORS headers');
      assert.strictEqual(res.headers['access-control-allow-credentials'], 'true');
      assert.strictEqual(res.body.success, false);
    });

    // 8. Admin endpoint with valid auth returns 200 WITH CORS headers
    await test('GET /api/admin/contact-settings with admin auth returns 200 WITH CORS headers', async () => {
      const res = await request('GET', '/api/admin/contact-settings', {
        headers: {
          Origin: 'https://giocasa.in',
          Accept: 'application/json',
          'x-admin-passcode': ADMIN_PASSCODE,
          Authorization: `Bearer ${ADMIN_PASSCODE}`,
        },
      });

      assert.strictEqual(res.status, 200);
      assert.strictEqual(res.headers['access-control-allow-origin'], 'https://giocasa.in');
      assert.strictEqual(res.headers['access-control-allow-credentials'], 'true');
      assert.strictEqual(res.body.success, true);
      assert.ok(res.body.data, 'Should return data object');
      assert.ok(res.body.data.whatsappNumber, 'Should return whatsappNumber');
    });

    // 9. 404 response to unknown API path includes CORS headers
    await test('GET /api/nonexistent-endpoint returns 404 WITH CORS headers', async () => {
      const res = await request('GET', '/api/nonexistent-endpoint', {
        headers: {
          Origin: 'https://giocasa.in',
          Accept: 'application/json',
        },
      });

      assert.strictEqual(res.status, 404);
      assert.strictEqual(res.headers['access-control-allow-origin'], 'https://giocasa.in', '404 response MUST include CORS headers');
      assert.strictEqual(res.headers['access-control-allow-credentials'], 'true');
      assert.strictEqual(res.body.success, false);
    });

    // 10. Existing API routes continue working with CORS headers
    await test('GET /api/health and /api/games return 200 WITH CORS headers', async () => {
      const healthRes = await request('GET', '/api/health', {
        headers: { Origin: 'https://giocasa.in' },
      });
      assert.strictEqual(healthRes.status, 200);
      assert.strictEqual(healthRes.headers['access-control-allow-origin'], 'https://giocasa.in');

      const gamesRes = await request('GET', '/api/games', {
        headers: { Origin: 'https://giocasa.in' },
      });
      assert.strictEqual(gamesRes.status, 200);
      assert.strictEqual(gamesRes.headers['access-control-allow-origin'], 'https://giocasa.in');
      assert.strictEqual(gamesRes.body.success, true);
    });
  } finally {
    await new Promise<void>((resolve) => {
      server.close(() => resolve());
    });
  }

  console.log('\n------------------------------------------------------');
  console.log(`Total: ${passed + failed} | Passed: ${passed} | Failed: ${failed}`);
  console.log('------------------------------------------------------\n');

  if (failed > 0) {
    process.exit(1);
  }
}

runTests().catch((err) => {
  console.error('Fatal test error:', err);
  process.exit(1);
});
