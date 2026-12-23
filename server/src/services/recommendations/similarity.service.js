import { RECOMMENDATION_CONFIG } from '../../config/recommendations.js';

const STOP_WORDS = new Set([
  'a', 'an', 'and', 'are', 'as', 'at', 'be', 'by', 'for', 'from', 'has', 'have',
  'in', 'is', 'it', 'its', 'of', 'on', 'or', 'that', 'the', 'this', 'to', 'with',
  'your', 'you', 'our', 'all', 'more', 'most', 'up', 'out', 'also', 'can', 'will',
  'designed', 'equipped', 'mode', 'modes', 'hours', 'hour', 'day', 'days', 'very',
  'high', 'built', 'into', 'over', 'non', 'per', 'via', 'who', 'them', 'than',
]);

function normalizeToken(word) {
  if (word.length <= 3) return word;
  if (word.endsWith('ies') && word.length > 4) return `${word.slice(0, -3)}y`;
  if (word.endsWith('ing') && word.length > 5) return word.slice(0, -3);
  if (word.endsWith('ed') && word.length > 4) return word.slice(0, -2);
  if (word.endsWith('es') && word.length > 4 && !/(ses|ss)$/.test(word)) {
    return word.slice(0, -2);
  }
  if (word.endsWith('s') && !word.endsWith('ss') && !word.endsWith('us') && word.length > 4) {
    return word.slice(0, -1);
  }
  return word;
}

export function tokenize(text) {
  if (!text || typeof text !== 'string') return [];
  const rawTokens = text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .split(/\s+/);

  const tokens = [];
  for (const raw of rawTokens) {
    if (!raw || raw.length < 2) continue;
    if (/^\d+$/.test(raw)) continue;
    if (STOP_WORDS.has(raw)) continue;
    const normalized = normalizeToken(raw);
    if (normalized.length >= 2 && !STOP_WORDS.has(normalized)) {
      tokens.push(normalized);
    }
  }
  return tokens;
}

function addWeightedTokens(freqMap, text, weight) {
  if (!text || weight <= 0) return;
  for (const token of tokenize(text)) {
    freqMap.set(token, (freqMap.get(token) || 0) + weight);
  }
}

export function extractProductTermFrequencies(product) {
  const tf = new Map();
  if (!product || typeof product !== 'object') return tf;

  addWeightedTokens(tf, product.name, 3);
  addWeightedTokens(tf, product.category, 2);

  if (typeof product.brand === 'string' && product.brand.trim()) {
    addWeightedTokens(tf, product.brand, 2.5);
  }

  if (Array.isArray(product.tags)) {
    for (const tag of product.tags) {
      if (typeof tag === 'string' && tag.trim()) {
        addWeightedTokens(tf, tag, 2);
      }
    }
  }

  if (product.attributes && typeof product.attributes === 'object') {
    const entries =
      product.attributes instanceof Map
        ? Array.from(product.attributes.entries())
        : Object.entries(product.attributes);
    for (const [key, value] of entries) {
      if (typeof value === 'string' && value.trim()) {
        addWeightedTokens(tf, `${key} ${value}`, 1);
      }
    }
  }

  addWeightedTokens(tf, product.description, 1);
  return tf;
}

export function normalizeVector(vec) {
  let sumSq = 0;
  for (const val of vec.values()) sumSq += val * val;
  const norm = Math.sqrt(sumSq);
  if (!norm || !Number.isFinite(norm)) return new Map();

  const normalized = new Map();
  for (const [term, val] of vec.entries()) {
    normalized.set(term, val / norm);
  }
  return normalized;
}

export function buildTfIdfIndex(products) {
  const safeProducts = Array.isArray(products) ? products : [];
  const docCount = safeProducts.length;
  const rawTFs = new Map();
  const docFreq = new Map();

  for (const product of safeProducts) {
    const id = String(product._id || product.id || '');
    if (!id) continue;
    const tf = extractProductTermFrequencies(product);
    rawTFs.set(id, tf);
    for (const term of tf.keys()) {
      docFreq.set(term, (docFreq.get(term) || 0) + 1);
    }
  }

  const idf = new Map();
  for (const [term, df] of docFreq.entries()) {
    idf.set(term, Math.log((docCount + 1) / (df + 1)) + 1);
  }

  const vectors = new Map();
  for (const [id, tf] of rawTFs.entries()) {
    const weighted = new Map();
    for (const [term, rawFreq] of tf.entries()) {
      const sublinearTf = 1 + Math.log(rawFreq);
      weighted.set(term, sublinearTf * (idf.get(term) || 1));
    }
    vectors.set(id, normalizeVector(weighted));
  }

  return { vectors, idf, docCount };
}

export function cosineSimilarity(vecA, vecB) {
  if (!vecA || !vecB || vecA.size === 0 || vecB.size === 0) return 0;
  const [smaller, larger] = vecA.size <= vecB.size ? [vecA, vecB] : [vecB, vecA];
  let dot = 0;
  for (const [term, val] of smaller.entries()) {
    const other = larger.get(term);
    if (other !== undefined) dot += val * other;
  }
  if (!Number.isFinite(dot)) return 0;
  return Math.max(0, Math.min(1, dot));
}

export function priceProximity(
  pricePaiseA,
  pricePaiseB,
  bandwidth = RECOMMENDATION_CONFIG.priceBandwidth
) {
  if (
    !Number.isFinite(pricePaiseA) ||
    !Number.isFinite(pricePaiseB) ||
    pricePaiseA <= 0 ||
    pricePaiseB <= 0
  ) {
    return 0.5;
  }
  const safeBw = bandwidth > 0 ? bandwidth : 0.85;
  const logDiff = Math.log(pricePaiseA) - Math.log(pricePaiseB);
  return Math.exp(-(logDiff * logDiff) / (2 * safeBw * safeBw));
}

export function computeProductSimilarity(
  targetProduct,
  candidateProduct,
  tfidfIndex,
  config = RECOMMENDATION_CONFIG
) {
  if (!targetProduct || !candidateProduct) {
    return { score: 0, textSimilarity: 0, sameCategory: false, sameBrand: false, priceSimilarity: 0 };
  }

  const targetId = String(targetProduct._id || targetProduct.id || '');
  const candidateId = String(candidateProduct._id || candidateProduct.id || '');
  const textSimilarity = cosineSimilarity(
    tfidfIndex?.vectors?.get(targetId),
    tfidfIndex?.vectors?.get(candidateId)
  );

  const targetCat = String(targetProduct.category || '').trim().toLowerCase();
  const candidateCat = String(candidateProduct.category || '').trim().toLowerCase();
  const sameCategory = Boolean(targetCat && candidateCat && targetCat === candidateCat);

  const targetBrand = String(targetProduct.brand || '').trim().toLowerCase();
  const candidateBrand = String(candidateProduct.brand || '').trim().toLowerCase();
  const sameBrand = Boolean(targetBrand && candidateBrand && targetBrand === candidateBrand);

  const priceSimilarity = priceProximity(
    targetProduct.pricePaise,
    candidateProduct.pricePaise,
    config.priceBandwidth
  );

  const w = config.similarityWeights;
  const rawScore =
    w.text * textSimilarity +
    w.category * (sameCategory ? 1 : 0) +
    w.price * priceSimilarity +
    (sameBrand ? 0.08 : 0);

  return {
    score: Math.max(0, Math.min(1, rawScore)),
    textSimilarity,
    sameCategory,
    sameBrand,
    priceSimilarity,
  };
}

export function computeUserContentSimilarity(userTermVector, candidateProduct, tfidfIndex) {
  if (!userTermVector || userTermVector.size === 0 || !candidateProduct) return 0;
  const id = String(candidateProduct._id || candidateProduct.id || '');
  return cosineSimilarity(userTermVector, tfidfIndex?.vectors?.get(id));
}

export default {
  tokenize,
  extractProductTermFrequencies,
  normalizeVector,
  buildTfIdfIndex,
  cosineSimilarity,
  priceProximity,
  computeProductSimilarity,
  computeUserContentSimilarity,
};
