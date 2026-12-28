import { randomUUID } from 'node:crypto';
import { SEARCH_CORPUS_LIMIT } from './intelligentSearch.service.js';

// A fixed, public-only keyspace; never derive a Redis key from a user query.
const prefix = 'shopsphere:prod:catalogue:v1';
const generationKey = prefix + ':generation';
const kinds = Object.freeze({ categories: 60, search: 45 });
const maxBytes = 512 * 1024;
const uuidPattern = /^[0-9a-f-]{36}$/i;
const objectIdPattern = /^[0-9a-f]{24}$/i;

export function redisConfig(runtime = process.env) {
  // Keep preview/development/test deployments off the production cache, even
  // if a credential accidentally gets synced to the wrong environment.
  if (runtime.VERCEL !== '1' || runtime.VERCEL_ENV !== 'production' ||
      (runtime.VERCEL_GIT_COMMIT_REF && runtime.VERCEL_GIT_COMMIT_REF !== 'main')) return null;
  const url = runtime.KV_REST_API_URL || runtime.UPSTASH_REDIS_REST_URL;
  const token = runtime.KV_REST_API_TOKEN || runtime.UPSTASH_REDIS_REST_TOKEN;
  if (typeof url !== 'string' || typeof token !== 'string' || !token.trim()) return null;
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'https:' || parsed.username || parsed.password ||
        parsed.search || parsed.hash || parsed.pathname !== '/') return null;
    return { url: parsed.origin, token };
  } catch { return null; }
}

const validGeneration = value => value === null || (typeof value === 'string' && uuidPattern.test(value));
const validData = (kind, data) => Array.isArray(data) && (kind === 'categories'
  ? data.every(x => typeof x === 'string')
  : data.length <= SEARCH_CORPUS_LIMIT && data.every(row => row &&
    typeof row._id === 'string' && objectIdPattern.test(row._id) &&
    ['name','category','description','brand'].every(k => typeof row[k] === 'string') &&
    Array.isArray(row.tags) && row.tags.every(t => typeof t === 'string')));

// Only the fields used by rankProducts are serialised. Prices, stock,
// active status, user identifiers and private information never enter Redis.
export function searchMetadata(rows) {
  return rows.map(row => ({
    _id: String(row._id), name: String(row.name ?? ''),
    category: String(row.category ?? ''), description: String(row.description ?? '').slice(0, 2000),
    brand: String(row.brand ?? ''), tags: Array.isArray(row.tags) ?
      row.tags.slice(0, 20).map(tag => String(tag).slice(0, 80)) : [],
  }));
}

export function createCatalogueCache({
  runtime = process.env,
  fetchImpl = (...args) => fetch(...args),
  clock = Date.now,
  timeoutMs = 500,
  cooldownMs = 15_000,
} = {}) {
  const config = redisConfig(runtime);
  let retryAfter = 0;
  const inFlight = new Map();

  async function command(args) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetchImpl(config.url, {
        method: 'POST', redirect: 'error', signal: controller.signal,
        headers: { Authorization: 'Bearer ' + config.token, 'Content-Type': 'application/json' },
        body: JSON.stringify(args),
      });
      if (!response.ok) throw new Error('Cache request failed.');
      const payload = await response.json();
      if (!payload || !Object.hasOwn(payload, 'result') || payload.error) throw new Error('Cache response invalid.');
      return payload.result;
    } catch {
      // Never log raw exceptions, headers, connection URLs or tokens.
      retryAfter = clock() + cooldownMs;
      throw new Error('Catalogue cache unavailable.');
    } finally { clearTimeout(timer); }
  }

  async function read(kind, load, fallback = load) {
    const bypass = async () => ({ value: await fallback(), status: 'bypass' });
    if (!Object.hasOwn(kinds, kind)) throw new Error('Unknown catalogue cache kind.');
    if (!config || clock() < retryAfter) return bypass();

    const key = prefix + ':' + kind;
    let generation, cached;
    try {
      const result = await command(['MGET', generationKey, key]);
      if (!Array.isArray(result) || result.length !== 2 || !validGeneration(result[0])) throw new Error('Invalid cache record.');
      [generation, cached] = result;
    } catch { return bypass(); }
    if (typeof cached === 'string' && Buffer.byteLength(cached) <= maxBytes) {
      try {
        const record = JSON.parse(cached);
        if (record.generation === generation && validData(kind, record.value)) {
          return { value: record.value, status: 'hit' };
        }
      } catch { /* corrupt/old record: rebuild from MongoDB */ }
    }

    // Coalesce concurrent misses within a warm function; never join a load
    // belonging to an older generation after an admin mutation.
    const existing = inFlight.get(kind);
    if (existing && existing.generation === generation) return existing.promise;

    const started = clock();
    const promise = (async () => {
      const value = await load(); // propagate database failures, not cache errors
      const ttl = kinds[kind] - Math.ceil(Math.max(0, clock() - started) / 1000);
      if (ttl <= 0 || !validData(kind, value)) return { value, status: 'bypass' };
      const encoded = JSON.stringify({ generation, value });
      if (Buffer.byteLength(encoded) > maxBytes) return { value, status: 'bypass' };
      try {
        const result = await command(['SET', key, encoded, 'EX', ttl]);
        return { value, status: result === 'OK' ? 'miss' : 'bypass' };
      } catch { return { value, status: 'bypass' }; }
    })();
    const entry = { generation, promise };
    inFlight.set(kind, entry);
    try { return await promise; }
    finally { if (inFlight.get(kind) === entry) inFlight.delete(kind); }
  }

  async function invalidate() {
    if (!config) return false;
    // A new generation makes every previously read snapshot obsolete, even
    // if a slow reader writes it after invalidation. Old records expire.
    // Writes must attempt invalidation even while the read circuit is open.
    try { return await command(['SET', generationKey, randomUUID()]) === 'OK'; }
    catch { return false; }
  }

  return { read, invalidate };
}

export const catalogueCache = createCatalogueCache();
