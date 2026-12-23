import express from 'express';
import rateLimit from 'express-rate-limit';
import { requireAuth } from '../middleware/auth.js';
import { attachRecommendationActor } from '../middleware/recommendationAuth.js';
import {
  validateInteractionInput,
  validatePreferencesInput,
} from '../validators/recommendation.validator.js';
import {
  issueGuestSession,
  getPersonalized,
  getSimilar,
  getFBT,
  getTrending,
  getRecent,
  trackInteraction,
  deleteHistory,
  getUserPreferences,
  patchUserPreferences,
} from '../controllers/recommendation.controller.js';

const router = express.Router();

const interactionLimiter = rateLimit({
  windowMs: 60 * 1000, // 1 minute
  max: 90,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    message: 'Too many interaction events. Please slow down.',
  },
});

const guestSessionLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 15,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    success: false,
    message: 'Too many guest session requests. Please try again later.',
  },
});

// Guest session token issuance (server-signed HMAC-SHA256 opaque token)
router.post('/guest-session', guestSessionLimiter, attachRecommendationActor, issueGuestSession);

// Public catalog-derived recommendation routes
router.get('/similar/:id', getSimilar);
router.get('/frequently-bought-together/:id', getFBT);
router.get('/trending', getTrending);

// Actor-scoped routes (authenticated user OR verified signed guest session)
router.get('/personalized', attachRecommendationActor, getPersonalized);
router.get('/recently-viewed', attachRecommendationActor, getRecent);
router.post(
  '/interactions',
  interactionLimiter,
  attachRecommendationActor,
  validateInteractionInput,
  trackInteraction
);
router.delete('/history', attachRecommendationActor, deleteHistory);

// Authenticated account privacy preferences
router.get('/preferences', requireAuth, getUserPreferences);
router.patch('/preferences', requireAuth, validatePreferencesInput, patchUserPreferences);

export default router;
