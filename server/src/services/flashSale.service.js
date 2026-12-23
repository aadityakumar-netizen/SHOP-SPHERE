export const noRunningSale = now => ({
  $or: [{ flashSale: null }, { 'flashSale.endsAt': { $lte: now } }],
});

export function quoteProduct(product, now = new Date()) {
  const { flashSale, ...base } = product;
  if (!flashSale || flashSale.endsAt <= now) return base;
  const available = Math.min(flashSale.remaining, product.stock);
  // Once the allocation sells out the rest of the inventory is regular price.
  // Keep the running campaign visible to its admin until it ends.
  return {
    ...base,
    flashSale: { ...flashSale, regularPricePaise: product.pricePaise, remaining: available },
    ...(available > 0 && { stock: available, pricePaise: flashSale.pricePaise }),
  };
}
