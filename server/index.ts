import express from 'express';
import cors from 'cors';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { config } from './config';
import { dbService } from './db';
import {
  securityHeaders,
  enforceHttps,
  sanitizeInputs,
  globalApiLimiter,
} from './middleware/security';
import bookingsRouter from './routes/bookings';
import adminRouter from './routes/admin';
import tournamentsRouter from './routes/tournaments';
import hallOfFameRouter from './routes/hallOfFame';
import adminTournamentsRouter from './routes/adminTournaments';
import adminPlayersRouter from './routes/adminPlayers';
import playersRouter from './routes/players';
import contactRouter from './routes/contact';
import reservationsRouter from './routes/reservations';
import adminReservationsRouter from './routes/adminReservations';
import adminPushRouter from './routes/adminPush';
import adminVerifyRouter from './routes/adminVerify';
import menuCustomizationsRouter from './routes/menuCustomizations';
import galleryRouter from './routes/gallery';
import heroRouter from './routes/hero';
import websiteImagesRouter from './routes/websiteImages';
import adminRecurringRouter from './routes/adminRecurring';
import { recurringBookingService } from './services/recurringBookingService';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();

// Trust reverse proxy (Render, Cloudflare, AWS)
app.set('trust proxy', 1);

// =========================================================================
// CORS CONFIGURATION (Registered FIRST before routes and security middleware)
// =========================================================================
export const allowedOrigins = [
  'https://giocasa.in',
  'https://www.giocasa.in',
  'https://giocasa1.netlify.app',
  ...(config.corsOrigin && config.corsOrigin !== '*'
    ? config.corsOrigin.split(',').map((o) => o.trim().replace(/\/$/, ''))
    : []),
];

export function isOriginAllowed(origin?: string): boolean {
  if (!origin) return true; // Allow non-browser callers (server-to-server, curl, mobile native)
  const clean = origin.trim().replace(/\/$/, '');

  // 1. Explicitly configured production origins
  if (allowedOrigins.some((o) => o.toLowerCase() === clean.toLowerCase())) {
    return true;
  }

  // 2. Apex and any subdomains under giocasa.in
  if (/^https:\/\/([a-zA-Z0-9-]+\.)*giocasa\.in$/i.test(clean)) {
    return true;
  }

  // 3. Netlify production and deploy preview domains
  if (
    clean.toLowerCase() === 'https://giocasa1.netlify.app' ||
    /^https:\/\/[a-z0-9-]+--giocasa1\.netlify\.app$/i.test(clean) ||
    /^https:\/\/[a-z0-9-]+--giocasa\.netlify\.app$/i.test(clean) ||
    /^https:\/\/giocasa[a-z0-9-]*\.netlify\.app$/i.test(clean)
  ) {
    return true;
  }

  // 4. Localhost and local IP development
  if (/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(clean)) {
    return true;
  }

  return false;
}

export const CORS_ALLOWED_HEADERS = [
  'Content-Type',
  'Authorization',
  'x-admin-passcode',
  'x-admin-token',
  'x-admin-refresh-token',
  'x-requested-with',
  'Accept',
  'Origin',
  'Cache-Control',
  'Pragma',
  'Expires',
  'If-Modified-Since',
  'If-None-Match',
  'Range',
  'X-Custom-Header',
];

export function applyCorsHeaders(req: express.Request, res: express.Response): void {
  const origin = req.headers.origin;
  if (origin && isOriginAllowed(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Access-Control-Allow-Credentials', 'true');
    res.setHeader('Vary', 'Origin');
  }
}

export const corsOptionsDelegate: cors.CorsOptionsDelegate<express.Request> = (req, callback) => {
  const origin = req.headers.origin;
  const isAllowed = isOriginAllowed(origin);

  // Dynamically accommodate any headers requested in preflight access-control-request-headers
  const requestedHeaders = req.headers['access-control-request-headers'];
  let allowedHeaders = CORS_ALLOWED_HEADERS;
  if (requestedHeaders && typeof requestedHeaders === 'string') {
    const parsed = requestedHeaders.split(',').map((h) => h.trim()).filter(Boolean);
    allowedHeaders = Array.from(new Set([...CORS_ALLOWED_HEADERS, ...parsed]));
  }

  const options: cors.CorsOptions = {
    origin: isAllowed ? origin : false,
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'DELETE', 'PATCH', 'OPTIONS', 'HEAD'],
    allowedHeaders,
    exposedHeaders: ['Content-Range', 'X-Content-Range', 'ETag', 'Cache-Control', 'Pragma'],
    optionsSuccessStatus: 200,
    maxAge: 86400, // 24 hours preflight cache
  };

  callback(null, options);
};

// 1. CORS Middleware (Must run BEFORE all routes and any security or authentication middleware)
app.use(cors(corsOptionsDelegate));

// 2. Enforce HTTPS in production (bypassing preflight OPTIONS)
app.use(enforceHttps);

// 3. Strict Security Headers (CSP, X-Frame-Options, X-Content-Type-Options, etc.)
app.use(securityHeaders);

// Dedicated body size limit for authenticated admin image uploads (up to 10MB)
app.use('/api/admin/uploads', express.json({ limit: '10mb' }));

// 4. Request body size limit (1MB default for all general JSON payloads)
app.use(express.json({ limit: '1mb' }));

// 5. Sanitize inputs to prevent NoSQL operator injection ($ and .)
app.use(sanitizeInputs);

// 6. Global API rate limiter (protects against scraping/flooding; easily permits 3s admin auto-sync)
app.use('/api', globalApiLimiter);

// Static serving for user-uploaded tournament and champion images
const uploadsPath = path.resolve(__dirname, '../public/assets/uploads');
if (!fs.existsSync(uploadsPath)) {
  fs.mkdirSync(uploadsPath, { recursive: true });
}
app.use('/assets/uploads', express.static(uploadsPath));

// Static serving for public assets (sw.js, manifest.webmanifest, icons)
const publicPath = path.resolve(__dirname, '../public');
app.use(express.static(publicPath));

// Request logging
app.use((req, res, next) => {
  const start = Date.now();
  res.on('finish', () => {
    const duration = Date.now() - start;
    if (req.path.startsWith('/api')) {
      console.log(`[${req.method}] ${req.path} -> ${res.statusCode} (${duration}ms)`);
    }
  });
  next();
});

// Process crash prevention guards
process.on('uncaughtException', (err) => {
  console.error('💥 Uncaught Exception in server process:', err);
});

process.on('unhandledRejection', (reason, promise) => {
  console.error('⚠️ Unhandled Rejection in server process at:', promise, 'reason:', reason);
});

// Health check endpoint (Available at both /api/health and /health)
const healthHandler = async (_req: express.Request, res: express.Response) => {
  try {
    const health = await dbService.getHealthStatus();
    const payload = {
      status: health.status,
      service: 'giocasa-gaming-booking',
      database: health.database,
      timezone: config.timezone,
      timestamp: new Date().toISOString(),
      uptimeSeconds: Math.floor(process.uptime()),
      details: health.details,
    };

    if (health.healthy) {
      return res.status(200).json(payload);
    } else {
      return res.status(503).json({
        ...payload,
        error: health.error || 'Service is initializing or database is unreachable',
      });
    }
  } catch (err: any) {
    return res.status(503).json({
      status: 'error',
      service: 'giocasa-gaming-booking',
      database: 'disconnected',
      error: err?.message || 'Health check error',
      timestamp: new Date().toISOString(),
      uptimeSeconds: Math.floor(process.uptime()),
    });
  }
};

app.get('/api/health', healthHandler);
app.get('/health', healthHandler);

// API Routes (More specific sub-routers mounted first)
app.use('/api/contact', contactRouter);
app.use('/api/contact-settings', contactRouter);
app.get('/api/games', async (req, res) => {
  try {
    const category = req.query.category as string;
    const isAvailableQuery = req.query.isAvailable;
    const isAvailable = isAvailableQuery !== undefined ? isAvailableQuery === 'true' : undefined;
    const games = await dbService.getGames({ category, isAvailable });
    return res.json({ success: true, data: games });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: 'Failed to retrieve games.' });
  }
});

app.get('/api/happy-hours', async (_req, res) => {
  try {
    const settings = await dbService.getHappyHoursSettings();
    return res.json({ success: true, data: settings });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: 'Failed to retrieve Happy Hours settings.' });
  }
});
app.use('/api/booking', bookingsRouter);
app.use('/api/bookings', bookingsRouter);
app.use('/api/reservations', reservationsRouter);
app.use('/api/tournaments', tournamentsRouter);
app.use('/api/hall-of-fame', hallOfFameRouter);
app.use('/api/menu', menuCustomizationsRouter);
app.use('/api/gallery', galleryRouter);
app.use('/api/hero', heroRouter);
app.use('/api/website-images', websiteImagesRouter);
app.use('/api/admin/website-images', websiteImagesRouter);
app.use('/api/admin/verify', adminVerifyRouter);
app.use('/api/admin/push', adminPushRouter);
app.use('/api/admin/reservations', adminReservationsRouter);
app.use('/api/admin/players', adminPlayersRouter);
app.use('/api/admin/recurring-schedules', adminRecurringRouter);
app.use('/api/admin', adminRouter);
app.use('/api/admin', adminTournamentsRouter);
app.use('/api/players', playersRouter);

// 404 handler for unknown API routes (guarantees CORS headers on 404 responses)
app.use((req, res, next) => {
  if (req.path.startsWith('/api')) {
    applyCorsHeaders(req, res);
    return res.status(404).json({ success: false, error: `API route ${req.originalUrl} not found.` });
  }
  next();
});

// Serve frontend production build from dist directory
const distPath = path.resolve(__dirname, '../dist');
if (fs.existsSync(distPath)) {
  app.use(express.static(distPath));

  app.use((req, res, next) => {
    if (req.method === 'GET' && !req.path.startsWith('/api')) {
      return res.sendFile(path.join(distPath, 'index.html'));
    }
    next();
  });
}

// Global error handler (guarantees CORS headers on 500 error responses & protects against stack trace leakage)
app.use((err: any, req: express.Request, res: express.Response, _next: express.NextFunction) => {
  applyCorsHeaders(req, res);

  if (err.message && err.message.startsWith('CORS Not Allowed')) {
    return res.status(403).json({ success: false, error: 'Forbidden: Request origin is not permitted.' });
  }
  console.error(`[Server Error] ${req.method} ${req.path}:`, err?.message || err);
  const isProd = process.env.NODE_ENV === 'production';
  res.status(err.status || 500).json({
    success: false,
    error: isProd ? 'Internal Server Error' : (err?.message || 'Internal Server Error'),
  });
});

// Start Server - Bind immediately to process.env.PORT on 0.0.0.0 for instant gateway readiness
const server = app.listen(config.port, '0.0.0.0', () => {
  console.log(`\n======================================================`);
  console.log(`🎮 GioCasa Gaming Booking API running on port ${config.port}`);
  console.log(`🌏 Timezone: ${config.timezone} (India Standard Time)`);
  console.log(`🌐 API Base: http://0.0.0.0:${config.port}/api`);
  console.log(`❤️ Health:   http://0.0.0.0:${config.port}/api/health`);
  console.log(`======================================================\n`);
});

// Initialize database immediately upon startup without blocking port listening
dbService
  .init()
  .then(() => {
    recurringBookingService.startScheduler();
  })
  .catch((err) => {
    console.error('Database Initialization Warning:', err);
  });

// Graceful termination for Render / Linux deployments
const shutdown = () => {
  console.log('🛑 Received shutdown signal, closing server gracefully...');
  recurringBookingService.stopScheduler();
  server.close(async () => {
    console.log('HTTP server closed.');
    await dbService.close();
    process.exit(0);
  });
};

process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);

export default app;
