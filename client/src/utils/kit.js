export const starterCategories = ['Audio', 'Electronics', 'Wearables'];
export const budgets = [10000, 12000, 15000];
export const defaultBudget = budgets[0];

// Prices stay in paise. An empty or unfinished input isn't a zero-rupee kit.
export function readBudget(value) {
  if (typeof value !== 'string' || !/^\d{1,10}(?:\.\d{0,2})?$/.test(value)) return null;
  const [whole, fraction = ''] = value.split('.');
  return Number(whole) * 100 + Number(fraction.padEnd(2, '0')) || null;
}

export function availableProducts(products, cart) {
  const quantities = new Map(cart.map(item => [item.product._id, item.quantity]));
  return products.filter(p =>
    p.isActive !== false && p.stock > (quantities.get(p._id) || 0) &&
    Number.isSafeInteger(p.pricePaise) && p.pricePaise > 0
  );
}

export const ratingPoints = product =>
  Number.isFinite(product.rating) ? Math.round(Math.max(0, Math.min(5, product.rating)) * 10) : 0;

// Multiple-choice knapsack. For each attainable rating sum, only the cheapest
// partial kit matters. The table grows with the number of categories, never
// with the shopper's budget. Sorted IDs break exact ties consistently.
export function buildKit(products, categories, budget, pins = new Map()) {
  if (!Number.isSafeInteger(budget) || budget <= 0) return { state: 'budget' };
  if (!categories.length) return { state: 'empty' };
  const groups = [...new Set(categories)].map(category => {
    const choices = products.filter(p => p.category === category &&
      (!pins.has(category) || pins.get(category) === p._id));
    choices.sort((a, b) => a._id.localeCompare(b._id));
    return { category, choices };
  });
  const missing = groups.filter(group => !group.choices.length).map(group => group.category);
  if (missing.length) return { state: 'missing', missing };

  const minimum = groups.reduce((sum, group) =>
    sum + group.choices.reduce((low, p) => Math.min(low, p.pricePaise), Infinity), 0);
  if (minimum > budget) return { state: 'short', minimum };

  let table = new Map([[0, { total: 0, items: [] }]]);
  for (const { choices } of groups) {
    const next = new Map();
    for (const [score, partial] of table) {
      for (const product of choices) {
        const total = partial.total + product.pricePaise;
        if (total > budget) continue;
        const sum = score + ratingPoints(product);
        if (!next.has(sum) || total < next.get(sum).total) {
          next.set(sum, { total, items: [...partial.items, product] });
        }
      }
    }
    table = next;
  }
  const best = Math.max(...table.keys());
  return { state: 'ready', ...table.get(best), score: best };
}

// Validate the exact picks again. A new optimum must never silently replace
// what the shopper saw, and one unavailable item must leave the cart intact.
export function mergeKit(cart, picks, latest) {
  if (!picks.length || new Set(picks.map(p => p._id)).size !== picks.length) return null;
  const available = new Map(availableProducts(latest, cart).map(p => [p._id, p]));
  const result = cart.slice();
  for (const pick of picks) {
    const current = available.get(pick._id);
    if (!current || current.pricePaise !== pick.pricePaise || current.category !== pick.category) {
      return null;
    }
    const index = result.findIndex(item => item.product._id === pick._id);
    const { _id, name, imageUrl, pricePaise, stock, slug, category, flashSale } = current;
    const item = {
      product: { _id, name, imageUrl, pricePaise, stock, slug, category, ...(flashSale && { flashSale }) },
      quantity: (result[index]?.quantity || 0) + 1,
    };
    if (index === -1) result.push(item);
    else result[index] = item;
  }
  return result;
}
