// Only the public production backend is allowed to publish or consume real jobs.
// Keep preview/local deployments isolated even if credentials are accidentally shared.
export const JOB_PATH = '/api/v1/internal/jobs/order-confirmation';
export const JOB_URL = 'https://shopsphere-backend-roan.vercel.app' + JOB_PATH;
export const RECOVERY_ID = 'shopsphere-order-confirmations-v1';
export const RECOVERY_CRON = '*/15 * * * *';
export const JOB_WINDOW_MS = 12 * 60 * 60 * 1000;
export const MAX_JOB_ATTEMPTS = 5;
export const TERMINAL_JOB_ERRORS = ['not_configured', 'invalid_recipient', 'validation_error', 'invalid_api_key',
  'restricted_api_key', 'invalid_idempotent_request', 'invalid_idempotency_key'];

export function jobConfig(env = process.env) {
  if (env.NODE_ENV === 'test' || env.VERCEL !== '1' ||
      env.VERCEL_ENV !== 'production' ||
      (env.VERCEL_GIT_COMMIT_REF && env.VERCEL_GIT_COMMIT_REF !== 'main')) return null;
  const token = env.QSTASH_TOKEN?.trim();
  const currentSigningKey = env.QSTASH_CURRENT_SIGNING_KEY?.trim();
  const nextSigningKey = env.QSTASH_NEXT_SIGNING_KEY?.trim();
  let url;
  try { url = new URL(env.QSTASH_URL?.trim() || 'https://qstash.upstash.io'); } catch { return null; }
  if (!token || !currentSigningKey || !nextSigningKey ||
      url.protocol !== 'https:' || !/^qstash(?:-[a-z0-9-]+)?\.upstash\.io$/.test(url.hostname) ||
      url.username || url.password || url.port || url.search || url.hash || url.pathname !== '/') return null;
  return { baseUrl: url.origin, token, currentSigningKey, nextSigningKey };
}

export const jobFields = (now = new Date()) => jobConfig() ? {
  confirmationJobCreatedAt: now,
  confirmationJobDeadline: new Date(now.getTime() + JOB_WINDOW_MS),
} : {};
