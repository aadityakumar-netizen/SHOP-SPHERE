import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import requestMonitoring from './middleware/requestMonitoring.js';
import rateLimit from 'express-rate-limit';
import env from './config/env.js';
import connectDB from './config/db.js';
import apiRouter from './routes/index.js';
import notFound from './middleware/notFound.js';
import errorHandler from './middleware/errorHandler.js';
import { createJobReceiver } from './services/orderJobs.service.js';
import { JOB_PATH } from './services/orderJobConfig.js';

const app = express();

// Vercel places exactly one managed reverse-proxy hop in front of a Function.
// Trust only that hop so express-rate-limit can use the client address, while
// local development and arbitrary multi-proxy headers remain untrusted.
app.set('trust proxy', process.env.VERCEL === '1' ? 1 : false);

// Capture only fixed, non-sensitive route groups, including early HTTP failures.
app.use(requestMonitoring);

// Security HTTP headers
app.use(helmet());

// CORS configuration: strictly permit configured frontend URL and local dev origins
const configuredClientUrls = (env.CLIENT_URL || '')
  .split(',')
  .map((url) => url.trim().replace(/\/+$/, ''))
  .filter(Boolean);

const allowedOrigins = Array.from(
  new Set([
    ...configuredClientUrls,
    'http://localhost:5173',
    'http://127.0.0.1:5173',
    'http://localhost:3000',
  ])
);

app.use(
  cors({
    origin: (origin, callback) => {
      // Allow requests with no origin (e.g. server-to-server, curl, Postman)
      if (!origin) {
        return callback(null, true);
      }

      const normalizedOrigin = origin.trim().replace(/\/+$/, '');
      if (allowedOrigins.includes(normalizedOrigin)) {
        return callback(null, true);
      }

      // Strictly disallow untrusted origins without reflecting them or exposing credentials
      return callback(null, false);
    },
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'Idempotency-Key', 'X-Razorpay-Signature', 'X-Guest-Session'],
    optionsSuccessStatus: 204,
  })
);

// Verify signed, size-limited QStash requests before parsing or connecting to DB.
app.post(JOB_PATH, express.raw({ type: 'application/json', limit: '8kb' }), createJobReceiver({ connect: connectDB }));

// Global API Rate Limiter
const generalLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 300, // Limit each IP to 300 requests per 15 minutes
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    message: 'Too many requests from this IP, please try again after 15 minutes.',
  },
});
app.use('/api', generalLimiter);

// Parse JSON bodies with rawBody preservation for Razorpay webhook verification
app.use(
  express.json({
    limit: '2mb',
    verify: (req, res, buf) => {
      // Store the raw Buffer for signature verification in webhooks
      req.rawBody = buf;
    },
  })
);

// Parse URL-encoded bodies
app.use(express.urlencoded({ extended: true, limit: '2mb' }));

// The Vercel entry point imports this module directly, bypassing server.js.
// Gate API requests on the shared connection promise so no controller can run
// a buffered Mongoose operation before MongoDB is ready. Health performs its
// own connection check so it can return a truthful 503 instead of an error.
app.use('/api/v1', async (req, res, next) => {
  if (req.path === '/health') {
    return next();
  }

  try {
    await connectDB();
    return next();
  } catch (error) {
    const unavailableError = new Error('Database is temporarily unavailable. Please retry shortly.');
    unavailableError.statusCode = 503;
    return next(unavailableError);
  }
});

// Mount Versioned API Routes
app.use('/api/v1', apiRouter);

// 404 Route Handler
app.use(notFound);

// Centralized Error Handler
app.use(errorHandler);

export default app;
