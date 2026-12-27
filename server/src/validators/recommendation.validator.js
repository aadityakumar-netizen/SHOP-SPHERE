import mongoose from 'mongoose';
import { RECOMMENDATION_CONFIG } from '../config/recommendations.js';

const ALLOWED_CLIENT_EVENTS = new Set(['view', 'search', 'add_to_cart', 'remove_from_cart']);

export function validateInteractionInput(req, res, next) {
  const { eventType, productId, category, searchQuery } = req.body || {};

  if (!eventType || typeof eventType !== 'string') {
    return res.status(400).json({
      success: false,
      message: 'eventType is required.',
    });
  }

  const normalizedType = eventType.trim();
  if (normalizedType === 'purchase') {
    return res.status(400).json({
      success: false,
      message:
        'Purchase events cannot be submitted by clients. Verified purchases are derived from backend order records.',
    });
  }

  if (!ALLOWED_CLIENT_EVENTS.has(normalizedType)) {
    return res.status(400).json({
      success: false,
      message: `Unsupported eventType. Allowed values: ${Array.from(ALLOWED_CLIENT_EVENTS).join(', ')}.`,
    });
  }

  if (normalizedType === 'search') {
    if (!searchQuery || typeof searchQuery !== 'string' || searchQuery.trim().length < 2) {
      return res.status(400).json({
        success: false,
        message: 'searchQuery must be a string with at least 2 characters.',
      });
    }
    if (category !== undefined && typeof category !== 'string') {
      return res.status(400).json({
        success: false,
        message: 'category must be a string.',
      });
    }
  } else {
    if (!productId || typeof productId !== 'string' || !mongoose.Types.ObjectId.isValid(productId)) {
      return res.status(400).json({
        success: false,
        message: 'A valid productId is required for this eventType.',
      });
    }
  }

  req.body.eventType = normalizedType;
  if (typeof category === 'string') {
    req.body.category = category.trim().slice(0, RECOMMENDATION_CONFIG.bounds.maxCategoryLength);
  }
  if (typeof searchQuery === 'string') {
    req.body.searchQuery = searchQuery.trim().slice(0, RECOMMENDATION_CONFIG.bounds.maxSearchLength);
  }
  return next();
}

export function validatePreferencesInput(req, res, next) {
  const { personalizationEnabled } = req.body || {};
  if (typeof personalizationEnabled !== 'boolean') {
    return res.status(400).json({
      success: false,
      message: 'personalizationEnabled must be a boolean.',
    });
  }
  return next();
}

export default {
  validateInteractionInput,
  validatePreferencesInput,
};
