import { launchSale, endSale } from '../controllers/flashSale.controller.js';
import express from 'express';
import { getJobStatus, setupJobRecovery } from '../services/orderJobs.service.js';
import {
  getAdminStats,
  getAllOrders,
  updateOrderStatus,
} from '../controllers/admin.controller.js';
import { requireAuth, requireAdmin } from '../middleware/auth.js';

const router = express.Router();

// Enforce both authentication and administrator authorization for all routes
router.use(requireAuth);
router.use(requireAdmin);

router.post('/flash-sales/:id', launchSale);
router.delete('/flash-sales/:id/:saleId', endSale);

// Only authenticated administrators can inspect/initialize the recovery schedule.
router.get('/background-jobs', async (req, res, next) => {
  res.set('Cache-Control', 'private, no-store');
  try { res.json(await getJobStatus()); } catch (err) { next(err); }
});
router.post('/background-jobs/recovery', async (req, res) => {
  res.set('Cache-Control', 'private, no-store');
  try {
    if (!await setupJobRecovery()) return res.status(404).json({ message: 'Background jobs are disabled in this environment.' });
    res.json({ success: true });
  } catch { res.status(503).json({ message: 'Recovery setup unavailable. Try again later.' }); }
});

// Dashboard stats
router.get('/stats', getAdminStats);

// Customer orders & fulfillment management
router.get('/orders', getAllOrders);
router.patch('/orders/:id/status', updateOrderStatus);

export default router;
