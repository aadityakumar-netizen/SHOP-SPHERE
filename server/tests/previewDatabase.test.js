import assert from 'node:assert/strict';
import test from 'node:test';
import { previewDatabaseName } from '../src/config/previewDatabase.js';

const preview = { VERCEL_ENV: 'preview' };

test('preview database guard accepts only explicit shopsphere_preview selection', () => {
  for (const uri of [
    'mongodb+srv://fake:fixture@example.invalid/shopsphere_preview?retryWrites=true&w=majority',
    'mongodb://127.0.0.1:27017/shopsphere_preview',
  ]) {
    assert.equal(previewDatabaseName(uri, preview), 'shopsphere_preview');
  }
  for (const uri of [
    undefined, '', 'bad', 'mongodb+srv://fake:fixture@example.invalid',
    'mongodb+srv://fake:fixture@example.invalid/shopsphere',
    'mongodb+srv://fake:fixture@example.invalid/shopsphere_preview_other',
    'mongodb+srv://fake:fixture@example.invalid/?authSource=shopsphere_preview',
  ]) {
    assert.throws(() => previewDatabaseName(uri, preview), /Preview database must be shopsphere_preview/);
  }
});

test('recommendation feature deployment fails closed even without preview system flag, local and production remain unaffected', () => {
  const backend = 'mongodb://localhost:27017/shopsphere';
  assert.throws(() => previewDatabaseName(backend, {
    VERCEL: '1', VERCEL_GIT_COMMIT_REF: 'feat/personalized-recommendations',
  }));
  assert.equal(previewDatabaseName(backend, { VERCEL_ENV: 'production' }), undefined);
  assert.equal(previewDatabaseName(backend, {}), undefined);
});
