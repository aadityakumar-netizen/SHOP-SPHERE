import { availableProducts, starterCategories } from './kit.js';

export function initialKitCategories(catalog, cart) {
  const categories = [...new Set(availableProducts(catalog, cart).map(p => p.category))];
  const preferred = starterCategories.filter(category => categories.includes(category));
  return preferred.length ? preferred : categories.slice(0, 3);
}

export function budgetAllocation(kit, budget) {
  if (kit.state !== 'ready' || !Number.isSafeInteger(budget) || budget <= 0 ||
      kit.total > budget || kit.total < 0) return null;
  return {
    remaining: budget - kit.total,
    percent: Math.round(100 * kit.total / budget),
    entries: kit.items.map(product => ({
      category: product.category, price: product.pricePaise,
      share: 100 * product.pricePaise / budget,
    })),
  };
}

export function kitRating(product) {
  return Number.isFinite(product.rating) && product.rating >= 0 && product.rating <= 5 &&
    Number.isFinite(product.numReviews) && product.numReviews > 0
    ? product.rating.toFixed(1) : null;
}
