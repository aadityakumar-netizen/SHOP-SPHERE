export const CATALOG_PAGE_SIZE = 12;
export const MAX_ADVANCED_RESULTS = 500;
export const SORT_OPTIONS = [
  ['relevance', 'Best match'], ['newest', 'Newest arrivals'], ['rating', 'Highest rated'], ['price-asc', 'Price: low to high'],
  ['price-desc', 'Price: high to low'], ['name-asc', 'Name: A to Z'],
];
export const PRICE_PRESETS = [
  { label: 'Up to ₹1,000', min: null, max: 100000 },
  { label: '₹1,000–₹5,000', min: 100000, max: 500000 },
  { label: '₹5,000 and above', min: 500000, max: null },
];
export const RATING_OPTIONS = [0, 3, 4, 4.5];

// Integer paise prevents decimal rounding errors at range boundaries.
export function parsePrice(value) {
  if (typeof value !== 'string' || !/^\d{1,8}(?:\.\d{1,2})?$/.test(value)) return null;
  const [rupees, fraction = ''] = value.split('.');
  return Number(rupees) * 100 + Number(fraction.padEnd(2, '0'));
}
export const priceInput = paise => paise == null ? '' : String(paise / 100);
export function validatePriceRange(min, max) {
  const low = min === '' ? null : parsePrice(min);
  const high = max === '' ? null : parsePrice(max);
  if ((min !== '' && low === null) || (max !== '' && high === null)) return { error: 'Enter a valid rupee amount (up to two decimal places).' };
  if (low != null && high != null && low > high) return { error: 'Minimum price cannot exceed maximum price.' };
  return { min: low, max: high };
}
export const DEFAULT_CATALOG_STATE = { search: '', category: 'all', sort: 'newest', stock: false, min: null, max: null, rating: 0, page: 1, view: 'grid' };
export function readCatalogState(params) {
  const sort = params.get('sort');
  const search = (params.get('search') || '').slice(0, 120);
  const rating = Number(params.get('rating') || 0);
  const rawPage = params.get('page') || '1';
  const page = /^\d{1,6}$/.test(rawPage) ? Math.min(100000, Math.max(1, Number(rawPage))) : 1;
  let min = parsePrice(params.get('minPrice'));
  let max = parsePrice(params.get('maxPrice'));
  if (min != null && max != null && min > max) [min, max] = [null, null];
  const requestedCategory = (params.get('category') || 'all').slice(0, 200).trim();
  return {
    search, category: !requestedCategory || requestedCategory.toLowerCase() === 'all' ? 'all' : requestedCategory,
    sort: SORT_OPTIONS.some(([value]) => value === sort) && (sort !== 'relevance' || search.trim()) ? sort : search.trim() ? 'relevance' : 'newest',
    stock: params.get('inStock') === 'true', min, max, rating: RATING_OPTIONS.includes(rating) ? rating : 0,
    page, view: params.get('view') === 'list' ? 'list' : 'grid',
  };
}
export function writeCatalogState(state) {
  const params = new URLSearchParams();
  if (state.search) params.set('search', state.search);
  if (state.category && state.category !== 'all') params.set('category', state.category);
  if (state.sort !== (state.search.trim() ? 'relevance' : 'newest') && (state.sort !== 'relevance' || state.search.trim())) params.set('sort', state.sort);
  if (state.stock) params.set('inStock', 'true');
  if (state.min != null) params.set('minPrice', priceInput(state.min));
  if (state.max != null) params.set('maxPrice', priceInput(state.max));
  if (state.rating) params.set('rating', String(state.rating));
  if (state.page > 1) params.set('page', String(state.page));
  if (state.view === 'list') params.set('view', 'list');
  return params;
}
export const hasAdvancedFilters = state => state.min != null || state.max != null || state.rating > 0;
export const filterCount = state => Number(Boolean(state.search.trim())) + Number(state.category !== 'all') + Number(state.stock) + Number(state.min != null || state.max != null) + Number(state.rating > 0);
// The existing backend applies regex search; treat shopper text as literal.
const escapeRegex = value => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
export function serverCatalogParams(state) {
  return { search: state.search.trim() ? escapeRegex(state.search.trim()) : undefined,
    category: state.category === 'all' ? undefined : escapeRegex(state.category), sort: state.sort, inStockOnly: state.stock,
    ...(state.search.trim() ? { searchMode: 'smart' } : {}) };
}
export class NarrowCatalogError extends Error {
  constructor() { super(`More than ${MAX_ADVANCED_RESULTS} products match. Choose a category or search term before using price or rating filters.`); this.name = 'NarrowCatalogError'; }
}
const changed = () => new Error('The catalogue changed while loading. Please retry.');
function validPage(data) {
  return Array.isArray(data?.products) && Number.isSafeInteger(data.totalProducts) && data.totalProducts >= 0 && Number.isSafeInteger(data.totalPages) && data.totalPages >= 1;
}
// Advanced filters work with the deployed API without changing backend routing.
// Only show exact counts after checking every matching page; never silently
// limit the result to the first page or make an unbounded catalog download.
export async function loadDiscoveryPage(getProducts, state, signal) {
  const advanced = hasAdvancedFilters(state);
  // The existing backend sorts by only one field. Name ordering avoids the
  // frequent equal-rating and equal-timestamp boundaries of a bulk fetch.
  // Sort the complete candidate set locally with a deterministic ID fallback.
  const base = serverCatalogParams(advanced ? { ...state, sort: state.sort === 'relevance' && state.search.trim() ? 'relevance' : 'name-asc' } : state);
  const fetchPage = async (page, limit) => {
    if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
    const data = await getProducts({ ...base, page, limit }, { signal });
    if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
    if (!validPage(data)) throw changed();
    return data;
  };
  if (!advanced) {
    const data = await fetchPage(state.page, CATALOG_PAGE_SIZE);
    return { products: data.products, totalProducts: data.totalProducts, totalPages: data.totalPages };
  }
  const size = 50;
  const first = await fetchPage(1, size);
  if (first.totalProducts > MAX_ADVANCED_RESULTS || first.totalPages > Math.ceil(MAX_ADVANCED_RESULTS / size)) throw new NarrowCatalogError();
  const expectedPages = Math.max(1, Math.ceil(first.totalProducts / size));
  if (first.totalPages !== expectedPages) throw changed();
  const all = new Map();
  const accept = data => {
    if (data.totalPages !== expectedPages || data.totalProducts !== first.totalProducts) throw changed();
    for (const product of data.products) {
      if (!product?._id || all.has(product._id)) throw changed();
      all.set(product._id, product);
    }
  };
  accept(first);
  for (let page = 2; page <= expectedPages; page++) accept(await fetchPage(page, size));
  if (all.size !== first.totalProducts) throw changed();
  const matches = [...all.values()].filter(product => {
    if ((state.min != null || state.max != null) && !Number.isSafeInteger(product.pricePaise)) return false;
    return (state.min == null || product.pricePaise >= state.min) && (state.max == null || product.pricePaise <= state.max) &&
      (state.rating === 0 || (Number.isFinite(product.rating) && product.rating >= state.rating));
  });
  const compareText = (a, b) => a < b ? -1 : a > b ? 1 : 0;
  const date = product => Date.parse(product.createdAt) || 0;
  const compare = {
    newest: (a,b) => date(b) - date(a),
    rating: (a,b) => (b.rating || 0) - (a.rating || 0),
    'price-asc': (a,b) => a.pricePaise - b.pricePaise,
    'price-desc': (a,b) => b.pricePaise - a.pricePaise,
    'name-asc': (a,b) => compareText(a.name || '',b.name || ''),
  }[state.sort] || (() => 0);
  if (state.sort !== 'relevance') matches.sort((a,b) => compare(a,b) || compareText(a._id,b._id));
  const start = (state.page - 1) * CATALOG_PAGE_SIZE;
  return { products: matches.slice(start, start + CATALOG_PAGE_SIZE), totalProducts: matches.length,
    totalPages: Math.max(1, Math.ceil(matches.length / CATALOG_PAGE_SIZE)) };
}

// Keep pagination compact regardless of catalog length or viewport width.
export function paginationItems(current, total) {
  if (total <= 5) return Array.from({ length: total }, (_, i) => i + 1);
  const chosen = [...new Set([1, current - 1, current, current + 1, total].filter(p => p >= 1 && p <= total))].sort((a,b) => a-b);
  return chosen.flatMap((p, i) => i && p - chosen[i - 1] > 1 ? [`gap-${p}`, p] : [p]);
}
