import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import env from '../config/env.js';
import { RECOMMENDATION_CONFIG } from '../config/recommendations.js';

const TOKEN_VERSION = 'v1';
const TOKEN_TYPE = 'rec_guest';
const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/**
 * Derive a purpose-separated signing key for guest recommendation sessions.
 * Uses RECOMMENDATION_GUEST_SECRET when explicitly configured, otherwise
 * derives a domain-separated key from JWT_SECRET so existing deployments work
 * without requiring new secrets. A guest token can never verify as a JWT or vice versa.
 */
function getSigningKey() {
  const baseSecret = env.RECOMMENDATION_GUEST_SECRET || env.JWT_SECRET;
  return createHmac('sha256', baseSecret)
    .update('shopsphere:rec-guest-session:v1')
    .digest();
}

function base64UrlEncode(input) {
  return Buffer.from(input).toString('base64url');
}

function base64UrlDecode(input) {
  return Buffer.from(input, 'base64url').toString('utf8');
}

function signPayload(encodedPayload) {
  return createHmac('sha256', getSigningKey())
    .update(`${TOKEN_VERSION}.${encodedPayload}`)
    .digest('base64url');
}

/**
 * Issue a new cryptographically signed opaque guest recommendation token.
 * Clients cannot forge, enumerate, or swap another guest's UUID.
 */
export function createGuestSessionToken(guestId = randomUUID(), ttlSeconds = RECOMMENDATION_CONFIG.guestSession.ttlSeconds) {
  const nowSec = Math.floor(Date.now() / 1000);
  const payload = {
    gid: guestId,
    typ: TOKEN_TYPE,
    iat: nowSec,
    exp: nowSec + ttlSeconds,
  };
  const encodedPayload = base64UrlEncode(JSON.stringify(payload));
  const signature = signPayload(encodedPayload);
  return {
    guestId,
    token: `${TOKEN_VERSION}.${encodedPayload}.${signature}`,
    expiresAt: new Date(payload.exp * 1000),
  };
}

/**
 * Verify a signed guest session token using constant-time signature comparison.
 * Returns the opaque guestId if valid, or null for missing, raw-UUID, tampered,
 * or expired tokens.
 */
export function verifyGuestSessionToken(token) {
  if (!token || typeof token !== 'string') return null;
  const parts = token.trim().split('.');
  if (parts.length !== 3) return null;

  const [version, encodedPayload, providedSig] = parts;
  if (version !== TOKEN_VERSION || !encodedPayload || !providedSig) return null;

  const expectedSig = signPayload(encodedPayload);
  const providedBuf = Buffer.from(providedSig);
  const expectedBuf = Buffer.from(expectedSig);
  if (providedBuf.length !== expectedBuf.length) return null;
  if (!timingSafeEqual(providedBuf, expectedBuf)) return null;

  try {
    const payload = JSON.parse(base64UrlDecode(encodedPayload));
    if (!payload || payload.typ !== TOKEN_TYPE) return null;
    if (typeof payload.gid !== 'string' || !UUID_REGEX.test(payload.gid)) return null;
    if (!Number.isFinite(payload.exp) || payload.exp <= Math.floor(Date.now() / 1000)) {
      return null;
    }
    return payload.gid;
  } catch {
    return null;
  }
}

/**
 * Parse a specific cookie value from req.headers.cookie without extra dependencies.
 */
export function parseCookieValue(cookieHeader, cookieName) {
  if (!cookieHeader || typeof cookieHeader !== 'string') return null;
  const pairs = cookieHeader.split(';');
  for (const pair of pairs) {
    const eqIndex = pair.indexOf('=');
    if (eqIndex === -1) continue;
    const key = pair.slice(0, eqIndex).trim();
    if (key === cookieName) {
      try {
        return decodeURIComponent(pair.slice(eqIndex + 1).trim());
      } catch {
        return null;
      }
    }
  }
  return null;
}

/**
 * Extract and verify the signed guest session from request headers or cookie.
 * Intentionally ignores unsigned raw UUID headers/query parameters.
 */
export function extractVerifiedGuestId(req) {
  const headerToken = req.get(RECOMMENDATION_CONFIG.guestSession.headerName);
  if (headerToken) {
    return verifyGuestSessionToken(headerToken);
  }
  const cookieToken = parseCookieValue(
    req.headers?.cookie,
    RECOMMENDATION_CONFIG.guestSession.cookieName
  );
  if (cookieToken) {
    return verifyGuestSessionToken(cookieToken);
  }
  return null;
}

/**
 * Attach the HttpOnly cookie carrying the signed guest session token.
 */
export function setGuestSessionCookie(res, token, expiresAt) {
  const isProd = env.NODE_ENV === 'production';
  res.cookie(RECOMMENDATION_CONFIG.guestSession.cookieName, token, {
    httpOnly: true,
    sameSite: isProd ? 'none' : 'lax',
    secure: isProd,
    expires: expiresAt,
    path: '/api/v1/recommendations',
  });
}

/**
 * Clear the guest session cookie.
 */
export function clearGuestSessionCookie(res) {
  const isProd = env.NODE_ENV === 'production';
  res.clearCookie(RECOMMENDATION_CONFIG.guestSession.cookieName, {
    httpOnly: true,
    sameSite: isProd ? 'none' : 'lax',
    secure: isProd,
    path: '/api/v1/recommendations',
  });
}

export default {
  createGuestSessionToken,
  verifyGuestSessionToken,
  extractVerifiedGuestId,
  setGuestSessionCookie,
  clearGuestSessionCookie,
};
