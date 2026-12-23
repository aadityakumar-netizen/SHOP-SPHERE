// One search intent determines both URL filtering and recommendation tracking.
export function buildStoreSearch(query, category = 'all') {
  const terms = query.trim();
  const activeCategory = category && category !== 'all' ? category : '';
  const params = new URLSearchParams();
  if (terms) params.set('search', terms);
  if (activeCategory) params.set('category', activeCategory);
  return {
    url: '/products' + (params.size ? '?' + params.toString() : ''),
    event: terms.length >= 2 ? { eventType: 'search', searchQuery: terms, category: activeCategory } : null,
  };
}
