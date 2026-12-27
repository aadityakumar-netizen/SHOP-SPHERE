import mongoose from 'mongoose';
import { RECOMMENDATION_CONFIG, getRetentionSeconds } from '../config/recommendations.js';

/**
 * Bounded, privacy-conscious user interaction store for recommendations.
 *
 * Design notes:
 * - Client-submitted events are restricted to browsing/intent actions.
 * - 'purchase' events are intentionally NOT stored here; verified purchase
 *   signals are derived exclusively from eligible backend Order records.
 * - Records require either an authenticated user ObjectId or a server-signed
 *   opaque guestId UUID (never device fingerprints, IPs, or emails).
 * - dedupeKey uses a unique partial index to drop duplicate refreshes/clicks atomically.
 * - createdAt carries a MongoDB TTL index for bounded 90-day retention.
 */
const userInteractionSchema = new mongoose.Schema(
  {
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    guestId: {
      type: String,
      default: null,
      trim: true,
      maxlength: 64,
    },
    eventType: {
      type: String,
      required: true,
      enum: {
        values: ['view', 'search', 'add_to_cart', 'remove_from_cart'],
        message: '{VALUE} is not a trackable client interaction event.',
      },
    },
    product: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Product',
      default: null,
    },
    category: {
      type: String,
      default: '',
      trim: true,
      maxlength: RECOMMENDATION_CONFIG.bounds.maxCategoryLength,
    },
    searchQuery: {
      type: String,
      default: '',
      trim: true,
      maxlength: RECOMMENDATION_CONFIG.bounds.maxSearchLength,
    },
    // Bucketed idempotency key (actor:event:target:windowBucket) preventing spam/refreshes
    dedupeKey: {
      type: String,
      required: true,
      trim: true,
      maxlength: 220,
    },
    createdAt: {
      type: Date,
      default: Date.now,
    },
  },
  {
    versionKey: false,
  }
);

// Require exactly one actor owner: authenticated user XOR signed guest session
userInteractionSchema.pre('validate', function (next) {
  const hasUser = Boolean(this.user);
  const hasGuest = Boolean(this.guestId);
  if (hasUser === hasGuest) {
    return next(
      new Error('UserInteraction must belong to exactly one of user or guestId.')
    );
  }
  if (this.eventType !== 'search' && !this.product) {
    return next(new Error(`Interaction event '${this.eventType}' requires a product reference.`));
  }
  return next();
});

// Query & retention indexes
userInteractionSchema.index({ dedupeKey: 1 }, { unique: true });
userInteractionSchema.index({ user: 1, createdAt: -1 });
userInteractionSchema.index({ guestId: 1, createdAt: -1 });
userInteractionSchema.index({ eventType: 1, product: 1, createdAt: -1 });
userInteractionSchema.index({ eventType: 1, createdAt: -1 });
userInteractionSchema.index(
  { createdAt: 1 },
  { expireAfterSeconds: getRetentionSeconds() }
);

const UserInteraction = mongoose.model('UserInteraction', userInteractionSchema);

export default UserInteraction;
