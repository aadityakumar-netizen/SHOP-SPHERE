// Project server time onto the browser clock. The server always makes the
// final decision on eligibility, even if the device clock changes.
export function saleTimes(data, now = Date.now()) {
  const offset = data.serverTime ? now - Date.parse(data.serverTime) : 0;
  for (const product of data.products || [data.product]) {
    const sale = product?.flashSale;
    if (sale) sale.deadline = Date.parse(sale.endsAt) + offset;
  }
  return data;
}

export function countdown(ms) {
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
