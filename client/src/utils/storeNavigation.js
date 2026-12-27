import { parsePrice, priceInput } from './catalogDiscovery.js';

// Recognize an explicit trailing price constraint, not arbitrary numbers in
// model names. Keep unsupported syntax as normal search text.
export function parseShoppingQuery(raw) {
  const input=String(raw??'').trim().slice(0,120);
  const match=input.match(/^(.*?)\s+(under|below|up to|over|above|at least)\s+(?:₹\s*|rs\.?\s*|inr\s*)?((?:\d{1,3}(?:,\d{3})+|\d{1,8})(?:\.\d{1,2})?)$/i);
  if(!match) return { terms:input };
  const amount=parsePrice(match[3].replaceAll(',',''));
  if(amount===null || !match[1].trim()) return { terms:input };
  const operator=match[2].toLowerCase();
  if(operator==='under'||operator==='below') return {terms:match[1].trim(),max:Math.max(0,amount-1)};
  if(operator==='up to') return {terms:match[1].trim(),max:amount};
  return {terms:match[1].trim(),min:amount+(operator==='at least'?0:1)};
}
// One search intent determines both URL filtering and recommendation tracking.
export function buildStoreSearch(query, category = 'all') {
  const { terms, min, max } = parseShoppingQuery(query);
  const activeCategory = category && category !== 'all' ? category : '';
  const params = new URLSearchParams();
  if (terms) params.set('search', terms);
  if (activeCategory) params.set('category', activeCategory);
  if (min != null) params.set('minPrice',priceInput(min));
  if (max != null) params.set('maxPrice',priceInput(max));
  return {
    url: '/products' + (params.size ? '?' + params.toString() : ''),
    event: terms.length >= 2 ? { eventType: 'search', searchQuery: terms, category: activeCategory } : null,
  };
}
