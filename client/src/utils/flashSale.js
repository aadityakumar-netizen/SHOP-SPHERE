// Project server time onto the browser clock. The server always makes the
// final decision on eligibility, even if the device clock changes.
export function saleTimes(data, now = Date.now()) {
  if (!data || typeof data !== 'object') return data;
  const products = [...(Array.isArray(data.products) ? data.products : []), data.product,
    ...(Array.isArray(data.items) ? data.items.map(entry => entry?.product || entry) : [])];
  for (const product of products) {
    const sale = product?.flashSale;
    if (sale) sale.deadline = projectDeadline(sale.endsAt, data.serverTime, now);
  }
  return data;
}

export function projectDeadline(endsAt, serverTime, now = Date.now()) {
  const end = Date.parse(endsAt), server = Date.parse(serverTime);
  return Number.isFinite(end) ? end + (Number.isFinite(server) ? now - server : 0) : now;
}

export function countdown(ms) {
  if (!Number.isFinite(ms)) return '00:00:00';
  const seconds = Math.max(0, Math.ceil(ms / 1000));
  return [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60]
    .map(n => String(n).padStart(2, '0')).join(':');
}

export function cartQuote(items, catalog) {
  const current = new Map(catalog.map(p => [p._id, p]));
  return items.map(({ product, quantity }) => {
    const latest = current.get(product._id);
    return {
      product: {
        ...product, stock: latest?.stock || 0, flashSale: latest?.flashSale,
        pricePaise: latest?.pricePaise ?? product.pricePaise,
      },
      quantity,
    };
  });
}
