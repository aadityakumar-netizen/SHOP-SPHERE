// UI-level checks complement the authoritative server-side checkout validation.
export function getPurchaseState(product, cartItems = [], requested = 1) {
  const stock = Number.isSafeInteger(product?.stock) && product.stock > 0 ? product.stock : 0;
  const validPrice = Number.isSafeInteger(product?.pricePaise) && product.pricePaise >= 100;
  const inCart = (Array.isArray(cartItems) ? cartItems : []).reduce((sum, item) =>
    item?.product?._id === product?._id && Number.isSafeInteger(item.quantity) && item.quantity > 0 ? sum + item.quantity : sum, 0);
  const remaining = Math.max(0, stock - inCart);
  // Maintain the original ten-per-add selection limit, not a ten-item cart cap.
  const maxQuantity = validPrice ? Math.min(10, remaining) : 0;
  const quantity = maxQuantity ? Math.max(1, Math.min(maxQuantity, Number.isSafeInteger(requested) ? requested : 1)) : 0;
  const subtotal = validPrice && Number.isSafeInteger(product.pricePaise * quantity) ? product.pricePaise * quantity : null;
  return { stock, validPrice, inCart, remaining, maxQuantity, quantity, subtotal, canPurchase: Boolean(quantity && subtotal !== null) };
}

export function productFacts(product) {
  const display = value => typeof value === 'string' ? value.trim() : typeof value === 'number' && Number.isFinite(value) ? String(value) : '';
  const result = [];
  const seen = new Set();
  const append = (label, value) => {
    const name = display(label), text = display(value);
    if (!name || !text || seen.has(name.toLowerCase())) return;
    seen.add(name.toLowerCase());
    result.push([name, text]);
  };
  append('Category', product?.category);
  append('Brand', product?.brand);
  const attributes = product?.attributes;
  if (attributes && typeof attributes === 'object' && !Array.isArray(attributes)) {
    for (const [key, value] of Object.entries(attributes)) {
      if (result.length >= 24) break;
      append(key, value);
    }
  }
  return result;
}

export function productLoadFailure(error) {
  return error?.response?.status === 404
    ? { missing: true, message: 'This product is no longer available or the link is incorrect.' }
    : { missing: false, message: 'Something went wrong while loading this product. Please try again.' };
}
