import express from 'express';
import mongoose from 'mongoose';
import env from '../config/env.js';
import connectDB from '../config/db.js';
import { jobConfig } from '../services/orderJobConfig.js';

const router = express.Router();

const DB_STATES = {
  0: 'disconnected',
  1: 'connected',
  2: 'connecting',
  3: 'disconnecting',
};

/**
 * @route   GET /api/v1/health
 * @desc    API Health check and system status
 * @access  Public
 */
router.get('/', async (req, res) => {
  let pingSucceeded = false;

  try {
    await connectDB();

    // A readyState of "connected" is useful, but an admin ping also proves
    // the function can currently communicate with the selected MongoDB server.
    await mongoose.connection.db.admin().ping();
    pingSucceeded = true;
  } catch (error) {
    // Details are logged by connectDB after URI credentials are redacted.
    console.error('[HEALTH CHECK] Database connectivity check failed.');
  }

  const readyState = mongoose.connection.readyState;
  const dbStatus = DB_STATES[readyState] || 'unknown';
  const isDbHealthy = readyState === 1 && pingSucceeded;

  res.status(isDbHealthy ? 200 : 503).json({
    success: isDbHealthy,
    service: 'ShopSphere API',
    version: '1.0.0',
    environment: env.NODE_ENV,
    timestamp: new Date().toISOString(),
    uptimeSeconds: Math.floor(process.uptime()),
    database: {
      status: dbStatus,
      readyState,
      reachable: isDbHealthy,
    },
    backgroundJobsConfigured: Boolean(jobConfig()),
    razorpayConfigured: Boolean(env.RAZORPAY_KEY_ID && env.RAZORPAY_KEY_SECRET && !env.RAZORPAY_KEY_ID.includes('placeholder')),
  });
});

export default router;
