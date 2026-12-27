// Fail before Mongoose opens any connection if this preview would select
// anything except the isolated database. Never include the URI in errors.
export function previewDatabaseName(uri, runtime = process.env) {
  const isolatedPreview = runtime.VERCEL_ENV === 'preview' ||
    (runtime.VERCEL === '1' &&
      ['feat/personalized-recommendations', 'feat/ui-ux-redesign'].includes(runtime.VERCEL_GIT_COMMIT_REF));
  if (!isolatedPreview) return undefined;

  let parsed;
  try { parsed = new URL(uri); } catch { /* fail closed below */ }
  if (!parsed || !['mongodb:', 'mongodb+srv:'].includes(parsed.protocol) ||
      parsed.pathname !== '/shopsphere_preview') {
    throw new Error('Preview database must be shopsphere_preview.');
  }
  return 'shopsphere_preview';
}
