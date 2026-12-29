import { readBudget } from './kit.js';

export const KIT_MAX_ITEMS = 20;
export const KIT_MAX_BUDGET = 999999999999;

// A template describes product types rather than hard-coded or fake SKUs.
// Match only current, available products. Missing types are clearly disclosed.
export const kitTemplates = [
  { id: 'study', name: 'Study & work', description: 'Study sessions, online classes and a productive desk.',
    types: [['Keyboard', /keyboard/i], ['Mouse', /mouse/i], ['Headphones or earbuds', /headphone|earbud/i], ['Laptop bag', /backpack|laptop bag/i]] },
  { id: 'creator', name: 'Content creator', description: 'Set up for recording, streaming and capturing on the move.',
    types: [['Camera', /web\s?camera|action camera/i], ['Gimbal', /gimbal/i], ['Audio', /headphone|earbud/i], ['Stand', /stand/i]] },
  { id: 'travel', name: 'Travel & fitness', description: 'Portable tech for daily travel and an active lifestyle.',
    types: [['Wearable', /watch|ring/i], ['Earbuds', /earbud/i], ['Charger', /charger/i], ['Backpack', /backpack/i]] },
];

export function makeTemplate(template, catalogue) {
  const products = [], missing = [];
  for (const [label, pattern] of template.types) {
    const best = catalogue.filter(p => p.isActive !== false && p.stock > 0 &&
      Number.isSafeInteger(p.pricePaise) && p.pricePaise > 0 &&
      pattern.test(p.name) && !products.some(item => item._id === p._id))
      .sort((a, b) => a.pricePaise - b.pricePaise || a._id.localeCompare(b._id))[0];
    if (best) products.push(best); else missing.push(label);
  }
  return { products, missing, budget: String(Math.max(1000, Math.ceil(products.reduce((sum, p) => sum + p.pricePaise, 0) / 100))) };
}

export function kitQuote(items, catalog, cart = []) {
  const lookup = new Map(catalog.map(p => [p._id, p]));
  const quantities = new Map(cart.map(row => [row.product._id, row.quantity]));
  const rows = items.map(item => {
    const product = lookup.get(item.productId);
    const available = !!product && product.isActive !== false && product.stock > (quantities.get(item.productId) || 0) &&
      Number.isSafeInteger(product.pricePaise) && product.pricePaise > 0;
    return { ...item, product, available };
  });
  const complete = rows.length > 0 && rows.every(row => row.product && Number.isSafeInteger(row.product.pricePaise) && row.product.pricePaise > 0);
  return { rows, total: complete ? rows.reduce((sum, row) => sum + row.product.pricePaise, 0) : null,
    available: complete && rows.every(row => row.available) };
}
export function kitPayload({ name, description, amount, items, isPublic }) {
  const budgetPaise = readBudget(amount);
  if (!name.trim() || name.trim().length > 80 || description.length > 500 ||
      !budgetPaise || budgetPaise < 100 || budgetPaise > KIT_MAX_BUDGET || !items.length || items.length > KIT_MAX_ITEMS) return null;
  return { name: name.trim(), description: description.trim(), budgetPaise, productIds: items.map(item => item.productId), isPublic };
}
