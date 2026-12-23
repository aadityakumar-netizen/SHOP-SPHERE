import User from '../models/User.js';
import { verifyToken } from '../utils/jwt.js';
import { extractVerifiedGuestId } from '../utils/guestSession.js';

/**
 * Resolve optional authenticated user OR cryptographically verified guest session.
 *
 * Security invariants:
 * - When an Authorization Bearer header is provided, it MUST be valid and active;
 *   invalid/expired tokens never silently fall back to another account or guest.
 * - Unsigned raw UUID headers (e.g., X-Guest-Id) are completely ignored; only
 *   HMAC-SHA256 server-signed guest session tokens are accepted.
 */
export async function attachRecommendationActor(req, res, next) {
  req.user = null;
  req.guestId = null;

  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    const token = authHeader.slice(7).trim();
    if (!token) {
      return res.status(401).json({
        success: false,
        message: 'Authentication token missing.',
      });
    }
    try {
      const decoded = verifyToken(token);
      const currentUser = await User.findById(decoded.id)
        .select('role isActive personalizationEnabled personalizationClearedAt')
        .lean();
      if (!currentUser || currentUser.isActive === false) {
        return res.status(401).json({
          success: false,
          message: 'Invalid or deactivated user session.',
        });
      }
      req.user = currentUser;
      // Authenticated requests are strictly isolated to the authenticated account
      // and never read or mix with guest session data.
      return next();
    } catch {
      return res.status(401).json({
        success: false,
        message: 'Invalid or expired authentication token.',
      });
    }
  }

  req.guestId = extractVerifiedGuestId(req);
  return next();
}

export default {
  attachRecommendationActor,
};
